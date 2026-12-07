import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { db, gamesSublevel, levelKeys } from "@main/level";
import { logger } from "@main/services/logger";
import { Ludusavi } from "@main/services/ludusavi";
import { Wine } from "@main/services/wine";
import { isGameRunning } from "@main/services/game-running-state";
import { updateGameRecord } from "@main/services/game-record-updater";
import { SystemPath } from "@main/services/system-path";
import {
  getFreeSaveSyncLudusaviName,
  getFreeSaveSyncOverrideKey,
  resolveFreeSaveSyncLudusaviTarget,
} from "./free-save-sync-layout";
import {
  discoverFreeSaveSyncFolders,
  findFolderSuggestionProvider,
} from "./free-save-sync-folders";
import {
  getFreeSaveSyncMachineId,
  isSnapshotFromAnotherMachine,
} from "./free-save-sync-remote";
import { probeSaveSyncLocation } from "./save-sync/location";
import { SAVE_SYNC_SHIPPED } from "../../shared/save-sync-feature";
import { folderSaveSyncBackend } from "./save-sync/backend.js";
import {
  getSaveSyncConfigStore,
  saveSyncGameKey,
  SAVE_SYNC_PLUGIN_ID,
  type SaveSyncGameConfig,
  type SaveSyncPluginConfig,
} from "./save-sync/config.js";
import {
  createSaveSyncEngine,
  type SaveSyncTransfer,
} from "./save-sync/engine.js";
import { SaveCloseOnceGate } from "./save-sync/close-once.js";
import { SnapshotStore } from "./save-sync/snapshot-store.js";
import { restoreCustomSnapshot } from "./save-sync/custom-restore.js";
import type {
  FreeSaveSyncBackup,
  FreeSaveSyncOverview,
  GameShop,
  UserPreferences,
} from "@types";
import type { SaveSyncDashboard } from "../../shared/plugins/save-sync-settings";
import type { PluginSettingValue } from "../../shared/plugins/types";

const getPreferences = () =>
  db.get<string, UserPreferences | null>(levelKeys.userPreferences, {
    valueEncoding: "json",
  });

const getConfigStore = () => {
  const userData = SystemPath.getPath("userData");
  if (!userData) throw new Error("save-sync/user-data-unavailable");
  return getSaveSyncConfigStore(userData);
};

const getSaveSyncMachineIdSafe = async (): Promise<string | null> => {
  const userData = SystemPath.getPath("userData");
  if (!userData) return null;
  return getFreeSaveSyncMachineId(userData).catch(() => null);
};

const describeFailure = (error: unknown): string => {
  const raw = error instanceof Error ? error.message : String(error);
  return (
    raw
      .replace(/^Error invoking remote method '[^']+': Error: /, "")
      .split("\n")[0] ?? "Unknown error"
  ).slice(0, 500);
};

const shouldRecordRemoteFailure = (error: unknown) => {
  const message = describeFailure(error).toLowerCase();
  return ![
    "save-sync/no-saves",
    "save-sync/game-running",
    "save-sync/plugin-inactive",
    "save-sync/folder-not-configured",
  ].some((code) => message.includes(code));
};

const recordRemoteFailure = async (
  shop: GameShop,
  objectId: string,
  error: unknown
) => {
  if (!shouldRecordRemoteFailure(error)) return;
  await getConfigStore()
    .recordFailure(shop, objectId, describeFailure(error))
    .catch(() => {});
};

const clearRemoteFailure = async (shop: GameShop, objectId: string) => {
  await getConfigStore()
    .clearFailure(shop, objectId)
    .catch(() => {});
};

const ludusaviTransfer: SaveSyncTransfer = {
  async capture({ shop, target, directory, winePrefix }) {
    const result = await Ludusavi.backupGame(
      shop,
      target,
      directory,
      winePrefix
    );
    const fileCount = Object.values(result.games).reduce(
      (total, game) => total + Object.keys(game.files).length,
      0
    );
    return { fileCount, totalBytes: result.overall.processedBytes };
  },
  async apply({ shop, target, directory, winePrefix, sourceRoot }) {
    if (target.startsWith("hydra:custom:") && sourceRoot) {
      const destination = await Ludusavi.getCustomGamePath(target);
      if (!destination) throw new Error("save-sync/no-saves");
      await restoreCustomSnapshot({
        backupDirectory: directory,
        sourceRoot,
        destination,
      });
      return;
    }
    await Ludusavi.restoreGame(shop, target, directory, winePrefix);
  },
  async preview({ shop, target, winePrefix }) {
    const preview = await Ludusavi.getBackupPreview(shop, target, winePrefix);
    if (!preview) return null;
    return {
      files: Object.values(preview.games).flatMap((game) =>
        Object.keys(game.files)
      ),
    };
  },
};

const createEngine = (selectedFolder: string) => {
  const backend = folderSaveSyncBackend;
  return createSaveSyncEngine({
    store: new SnapshotStore(backend.resolveRoot(selectedFolder)),
    transfer: ludusaviTransfer,
    machineId: getSaveSyncMachineIdSafe,
  });
};

const selectedFolderFromPreferences = async (): Promise<string | null> => {
  const preferences = await getPreferences();
  return preferences?.saveSyncFolderPath ?? null;
};

/** Plugin mode reads its own folder; legacy mode keeps the old preference. */
const getSelectedFolder = async (): Promise<string | null> => {
  const config = await getConfigStore().read();
  if (config.mode === "plugin") {
    if (config.folderPath) return config.folderPath;
    const legacy = await selectedFolderFromPreferences();
    if (legacy) await getConfigStore().setFolder(legacy);
    return legacy;
  }
  return (await selectedFolderFromPreferences()) ?? config.folderPath;
};

export type SaveSyncHookName = "pre-launch-pull" | "post-exit-backup";

type SaveHookRunner = (
  hook: SaveSyncHookName,
  context: { shop: GameShop; objectId: string }
) => Promise<boolean>;

let saveHookRunner: SaveHookRunner | null = null;

/**
 * Installed by the plugin service. A declared hook owns the decision, so the
 * launcher skips its built-in path and never runs two managers at once.
 */
export const setSaveHookRunner = (runner: SaveHookRunner | null) => {
  saveHookRunner = runner;
};

const runProviderSaveHook = async (
  hook: SaveSyncHookName,
  game: { shop: GameShop; objectId: string }
): Promise<boolean> => {
  if (!saveHookRunner) return false;
  try {
    return await saveHookRunner(hook, {
      shop: game.shop,
      objectId: game.objectId,
    });
  } catch (error) {
    logger.warn(`GNF Sync ${hook} hook failed`, error);
    return true;
  }
};

export interface SaveSyncRuntimeState {
  mode: SaveSyncPluginConfig["mode"];
  providerActive: boolean;
  legacyRetired: boolean;
  /** The user's master preference, independent of provider availability. */
  masterEnabled: boolean;
  /** Whether the engine may run for this game. */
  engineActive: boolean;
}

export const getSaveSyncRuntimeState =
  async (): Promise<SaveSyncRuntimeState> => {
    const config = await getConfigStore().read();
    if (!SAVE_SYNC_SHIPPED) {
      return {
        mode: config.mode,
        providerActive: false,
        legacyRetired:
          config.mode === "plugin" && config.legacyRetiredAt !== null,
        masterEnabled: config.enabled !== false,
        engineActive: false,
      };
    }
    const providerActive =
      config.mode === "plugin"
        ? getConfigStore().isProviderActive()
        : config.mode === "legacy";
    const legacyRetired =
      config.mode === "plugin" && config.legacyRetiredAt !== null;
    return {
      mode: config.mode,
      providerActive,
      legacyRetired,
      masterEnabled: config.enabled !== false,
      engineActive:
        config.enabled !== false &&
        config.mode !== "disabled" &&
        providerActive,
    };
  };

/**
 * Resolves per-game policy. In plugin mode the config is authoritative, but a
 * game that has never been touched lazily adopts its legacy record so an
 * upgrade does not lose an existing opt-in.
 */
const getGameConfig = async (game: {
  shop: GameShop;
  objectId: string;
  freeSaveSyncEnabled?: boolean;
  freeSaveSyncPullBeforeLaunch?: boolean;
}): Promise<SaveSyncGameConfig> => {
  const config = await getConfigStore().read();
  if (config.mode !== "plugin") {
    return {
      enabled: game.freeSaveSyncEnabled === true,
      pullBeforeLaunch: game.freeSaveSyncPullBeforeLaunch === true,
    };
  }
  const entry = config.games[saveSyncGameKey(game.shop, game.objectId)];
  if (entry) {
    const settings = entry.settings ?? {};
    return {
      ...entry,
      enabled:
        typeof settings.enabled === "boolean"
          ? settings.enabled
          : entry.enabled === true,
      pullBeforeLaunch:
        typeof settings.pullBeforeLaunch === "boolean"
          ? settings.pullBeforeLaunch
          : entry.pullBeforeLaunch === true,
    };
  }
  return {
    enabled: game.freeSaveSyncEnabled === true,
    pullBeforeLaunch: game.freeSaveSyncPullBeforeLaunch === true,
  };
};

export const isFreeSaveSyncReadyForGame = async (game: {
  freeSaveSyncEnabled?: boolean;
  shop: GameShop;
  objectId: string;
}): Promise<boolean> => {
  const runtime = await getSaveSyncRuntimeState();
  if (!runtime.engineActive) return false;
  const config = await getGameConfig(game);
  if (config.enabled !== true) return false;
  const selectedFolder = await getSelectedFolder();
  return await folderSaveSyncBackend.isAvailable(selectedFolder);
};

/**
 * Retirement guard: after the plugin takes ownership, a disabled or removed
 * plugin keeps Hydra Cloud paused instead of silently resuming as if nothing
 * had happened. The user must re-enable a manager explicitly.
 */
export const shouldKeepHydraAutomaticSyncPaused = async (game: {
  shop: GameShop;
  objectId: string;
  freeSaveSyncEnabled?: boolean;
  freeSaveSyncPullBeforeLaunch?: boolean;
}): Promise<boolean> => {
  if (!SAVE_SYNC_SHIPPED) return false;
  if (await isFreeSaveSyncReadyForGame(game)) return true;
  const runtime = await getSaveSyncRuntimeState();
  if (!runtime.legacyRetired) return false;
  const config = await getGameConfig(game);
  return config.enabled === true && !runtime.providerActive;
};

const ensureSyncFolder = async (selectedFolder: string) => {
  const root = await folderSaveSyncBackend.prepare(selectedFolder);
  await fsp.mkdir(root, { recursive: true });
  const writable = await fsp
    .access(root, fs.constants.W_OK)
    .then(() => true)
    .catch(() => false);
  if (!writable) throw new Error("save-sync/folder-not-writable");
};

const resolveSaveSource = async (game: {
  shop: GameShop;
  objectId: string;
  title?: string | null;
}) => {
  const customSavePath = await Ludusavi.getCustomGamePath(
    getFreeSaveSyncOverrideKey(game)
  );
  return {
    customSavePath,
    target: resolveFreeSaveSyncLudusaviTarget(game, customSavePath),
  };
};

const createBackup = async (
  shop: GameShop,
  objectId: string,
  label: string | null,
  options: {
    quiet?: boolean;
    allowWhileRunning?: boolean;
    safety?: boolean;
  } = {}
): Promise<FreeSaveSyncBackup> => {
  const runtime = await getSaveSyncRuntimeState();
  if (!runtime.engineActive) throw new Error("save-sync/plugin-inactive");
  const selectedFolder = await getSelectedFolder();
  if (!selectedFolder) throw new Error("save-sync/folder-not-configured");
  if (!options.allowWhileRunning && isGameRunning(objectId, shop)) {
    throw new Error("save-sync/game-running");
  }
  try {
    await ensureSyncFolder(selectedFolder);
  } catch (error) {
    await recordRemoteFailure(shop, objectId, error);
    throw error;
  }

  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  if (!game) throw new Error("game/not-found-local");
  const { target, customSavePath } = await resolveSaveSource(game);
  const winePrefix = Wine.getEffectivePrefixPath(game.winePrefixPath, objectId);
  const engine = createEngine(selectedFolder);

  try {
    const backup = await engine.createSnapshot({
      shop,
      objectId,
      title: game.title,
      target,
      winePrefix,
      customSavePath,
      label,
      safety: options.safety === true,
      allowWhileRunning: options.allowWhileRunning === true,
      isRunning: isGameRunning(objectId, shop),
    });
    await updateGameRecord(levelKeys.game(shop, objectId), {
      freeSaveSyncLastAt: new Date(backup.createdAt),
    });
    await clearRemoteFailure(shop, objectId);
    return backup;
  } catch (error) {
    if (!options.quiet) logger.warn("Free save sync backup failed", error);
    await recordRemoteFailure(shop, objectId, error);
    throw error;
  }
};

const restoreBackup = async (
  shop: GameShop,
  objectId: string,
  backupId: string
): Promise<FreeSaveSyncBackup> => {
  const runtime = await getSaveSyncRuntimeState();
  if (!runtime.engineActive) throw new Error("save-sync/plugin-inactive");
  const selectedFolder = await getSelectedFolder();
  if (!selectedFolder) throw new Error("save-sync/folder-not-configured");
  if (isGameRunning(objectId, shop)) throw new Error("save-sync/game-running");

  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  const target = game
    ? (await resolveSaveSource(game)).target
    : getFreeSaveSyncLudusaviName({ shop, objectId });
  // Snapshot metadata records the source prefix for diagnostics. Restoring
  // targets this machine's prefix so a cross-OS snapshot still works.
  const winePrefix = Wine.getEffectivePrefixPath(
    game?.winePrefixPath,
    objectId
  );
  const engine = createEngine(selectedFolder);
  const backup = await engine.restoreSnapshot({
    shop,
    objectId,
    target,
    winePrefix,
    backupId,
    isRunning: false,
  });
  if (game) {
    await updateGameRecord(levelKeys.game(shop, objectId), {
      freeSaveSyncLastAt: new Date(),
    });
  }
  return backup;
};

const deleteBackup = async (
  shop: GameShop,
  objectId: string,
  backupId: string
): Promise<void> => {
  const selectedFolder = await getSelectedFolder();
  if (!selectedFolder) throw new Error("save-sync/folder-not-configured");
  const engine = createEngine(selectedFolder);
  const metadata = await engine.getSnapshotMetadata(
    { shop, objectId },
    backupId
  );
  if (!metadata) {
    // Missing or unreadable metadata means ownership is unknown. Fail closed
    // rather than deleting a snapshot that may belong to the other PC.
    throw new Error("save-sync/snapshot-metadata-missing");
  }
  if (
    isSnapshotFromAnotherMachine(
      metadata,
      os.hostname(),
      await getSaveSyncMachineIdSafe()
    )
  ) {
    // The other PC's snapshots are its recovery history. A local delete must
    // never remove them; the user can remove them on the machine that wrote
    // them or in the storage provider's own client.
    throw new Error("save-sync/remote-snapshot-protected");
  }
  await engine.deleteSnapshot({ shop, objectId }, backupId);
};

const getOverview = async (
  shop: GameShop,
  objectId: string
): Promise<FreeSaveSyncOverview> => {
  const runtime = await getSaveSyncRuntimeState();
  const selectedFolder = await getSelectedFolder();
  const folder = selectedFolder
    ? folderSaveSyncBackend.resolveRoot(selectedFolder)
    : null;
  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  const gameConfig = game
    ? await getGameConfig(game)
    : { enabled: false, pullBeforeLaunch: false };
  const engine = selectedFolder ? createEngine(selectedFolder) : null;
  const localMachineId = await getSaveSyncMachineIdSafe();
  const backups = engine
    ? (await engine.listBackups({ shop, objectId })).map((backup) => ({
        ...backup,
        fromThisMachine: !isSnapshotFromAnotherMachine(
          backup,
          os.hostname(),
          localMachineId
        ),
      }))
    : [];
  const source = game ? await resolveSaveSource(game) : null;
  const ludusaviName = game ? getFreeSaveSyncLudusaviName(game) : objectId;
  const folderSuggestions = discoverFreeSaveSyncFolders({
    platform: process.platform,
    homeDir: os.homedir(),
    env: process.env,
  });
  const localLastBackupAt = game?.freeSaveSyncLastAt
    ? new Date(game.freeSaveSyncLastAt).getTime()
    : null;
  const newerBackup = engine
    ? await engine.findNewerRemote({ shop, objectId }, localLastBackupAt)
    : null;
  const failure = game
    ? (await getConfigStore().read()).failures[
        saveSyncGameKey(game.shop, game.objectId)
      ]
    : undefined;
  const localChangedSinceBackup =
    engine && source
      ? await engine
          .hasLocalChangesSince({
            shop,
            target: source.target,
            winePrefix: Wine.getEffectivePrefixPath(
              game?.winePrefixPath,
              objectId
            ),
            lastBackupAt:
              localLastBackupAt !== null ? new Date(localLastBackupAt) : null,
          })
          // A failed scan must not look like "no local changes"; block the
          // automatic pull and leave the decision to the user.
          .catch(() => true)
      : false;

  const enabled = gameConfig.enabled === true;
  const folderAvailable =
    await folderSaveSyncBackend.isAvailable(selectedFolder);

  let nativeCloudWarning: string | null = null;
  if (enabled) {
    if (!runtime.providerActive && runtime.legacyRetired) {
      nativeCloudWarning =
        "GNF Sync is retired here because its plugin is disabled or removed. Automatic Hydra Cloud sync stays paused so nothing silently overwrites your saves. Re-enable the GNF Sync plugin to resume, or turn this game's sync off to hand control back.";
    } else if (!runtime.masterEnabled) {
      nativeCloudWarning =
        "Save Sync is off for this PC, so Hydra Cloud automatic sync can resume for this game. The game's local saves are untouched.";
    } else if (!folderAvailable) {
      nativeCloudWarning =
        "GNF Sync is on, but its folder is unavailable. Hydra Cloud automatic sync will resume until the folder is reconnected; restore from a snapshot when it is back.";
    } else if (shop === "steam" || shop === "epic") {
      nativeCloudWarning =
        "Hydra Cloud automatic sync is paused for this game while GNF Sync is on. Your Steam or Epic client may still sync it; keep only one automatic save system enabled there. Manual Hydra Cloud actions stay available.";
    } else {
      nativeCloudWarning =
        "Hydra Cloud automatic sync is paused for this game while GNF Sync is on. Manual Hydra Cloud actions stay available.";
    }
  } else if (shop === "steam" || shop === "epic") {
    nativeCloudWarning =
      "Your Steam or Epic client may also sync this game. Keep only one save system enabled for it.";
  }

  return {
    folderPath: folder,
    folderConfigured: Boolean(selectedFolder),
    folderAvailable,
    masterEnabled: runtime.masterEnabled,
    engineActive: runtime.engineActive,
    folderSuggestions,
    folderProvider: findFolderSuggestionProvider(
      folderSuggestions,
      selectedFolder
    ),
    enabled,
    pullBeforeLaunch: enabled && gameConfig.pullBeforeLaunch === true,
    ludusaviName,
    customSavePath: source?.customSavePath ?? null,
    lastBackupAt: game?.freeSaveSyncLastAt
      ? new Date(game.freeSaveSyncLastAt).toISOString()
      : (backups[0]?.createdAt ?? null),
    newerBackup,
    backups,
    gameRunning: isGameRunning(objectId, shop),
    nativeCloudWarning,
    managedByPlugin: runtime.legacyRetired,
    pluginActive: runtime.mode === "plugin" && runtime.providerActive,
    legacyRetired: runtime.legacyRetired,
    localChangedSinceBackup,
    lastRemoteFailure: failure ?? null,
  };
};

const selectFolder = async (rawFolderPath: string): Promise<void> => {
  const probe = await probeSaveSyncLocation(rawFolderPath);
  if (!probe.ok) {
    throw new Error(
      `save-sync/folder-unreachable:${probe.reason}: ${probe.message}`
    );
  }
  const resolved = path.resolve(rawFolderPath);
  const store = getConfigStore();
  const config = await store.read();
  if (config.mode === "plugin") {
    await store.setFolder(resolved);
    return;
  }
  const preferences = (await getPreferences()) ?? {};
  await db.put<string, UserPreferences>(
    levelKeys.userPreferences,
    { ...preferences, saveSyncFolderPath: resolved },
    { valueEncoding: "json" }
  );
  // The legacy preference is authoritative in this mode, but keeping the
  // config copy current prevents an old plugin folder winning after resume.
  await store.setFolder(resolved);
};

const selectSuggestedFolder = async (suggestionId: string): Promise<void> => {
  const suggestions = discoverFreeSaveSyncFolders({
    platform: process.platform,
    homeDir: os.homedir(),
    env: process.env,
  });
  const suggestion = suggestions.find((entry) => entry.id === suggestionId);
  if (!suggestion) throw new Error("save-sync/suggestion-not-found");
  await selectFolder(suggestion.path);
};

/** Explicit "Test this location" action; does not change the saved folder. */
const testFolder = async (rawFolderPath: string) => {
  if (typeof rawFolderPath !== "string" || rawFolderPath.length === 0) {
    throw new Error("save-sync/folder-not-configured");
  }
  return probeSaveSyncLocation(rawFolderPath);
};

const setMasterEnabled = async (enabled: boolean): Promise<void> => {
  await getConfigStore().setMasterEnabled(enabled === true);
};

/**
 * Explicit recovery when an installed extension retired the built-in path and
 * was later removed or disabled. This never happens on its own.
 */
const resumeBuiltIn = async (): Promise<void> => {
  const store = getConfigStore();
  const config = await store.read();
  if (config.mode !== "plugin") return;
  if (store.isProviderActive()) throw new Error("save-sync/plugin-active");

  // The legacy side owns the folder and game records after this resume. Copy
  // the plugin's latest values first so the built-in engine cannot fall back
  // to an older folder or an older per-game choice.
  if (config.folderPath) {
    const preferences = (await getPreferences()) ?? {};
    await db.put<string, UserPreferences>(
      levelKeys.userPreferences,
      { ...preferences, saveSyncFolderPath: config.folderPath },
      { valueEncoding: "json" }
    );
  }
  for (const [key, entry] of Object.entries(config.games)) {
    const separator = key.indexOf(":");
    if (separator <= 0) continue;
    const shop = key.slice(0, separator) as GameShop;
    const objectId = key.slice(separator + 1);
    if (!objectId) continue;
    const settings = entry.settings ?? {};
    const enabled =
      typeof settings.enabled === "boolean" ? settings.enabled : entry.enabled;
    const pullBeforeLaunch =
      typeof settings.pullBeforeLaunch === "boolean"
        ? settings.pullBeforeLaunch
        : entry.pullBeforeLaunch;
    if (typeof enabled !== "boolean" && typeof pullBeforeLaunch !== "boolean") {
      continue;
    }
    await updateGameRecord(levelKeys.game(shop, objectId), {
      ...(typeof enabled === "boolean" ? { freeSaveSyncEnabled: enabled } : {}),
      ...(typeof pullBeforeLaunch === "boolean"
        ? { freeSaveSyncPullBeforeLaunch: pullBeforeLaunch }
        : {}),
    });
  }

  await store.resumeBuiltIn();
};

/**
 * The Settings dashboard. It reads the existing per-game binding records and
 * never creates a second preference store, so a game toggled here is the same
 * switch the game's own Options panel reads.
 */
const getDashboard = async (): Promise<SaveSyncDashboard> => {
  const config = await getConfigStore().read();
  const runtime = await getSaveSyncRuntimeState();
  const selectedFolder = await getSelectedFolder();
  const folderSuggestions = discoverFreeSaveSyncFolders({
    platform: process.platform,
    homeDir: os.homedir(),
    env: process.env,
  });
  const games: SaveSyncDashboard["games"] = [];

  for await (const [, game] of gamesSublevel.iterator()) {
    const gameConfig = await getGameConfig(game);
    const key = saveSyncGameKey(game.shop, game.objectId);
    games.push({
      shop: game.shop,
      objectId: game.objectId,
      title: game.title?.trim() || game.objectId,
      enabled: gameConfig.enabled === true,
      pullBeforeLaunch:
        gameConfig.enabled === true && gameConfig.pullBeforeLaunch === true,
      lastBackupAt: game.freeSaveSyncLastAt
        ? new Date(game.freeSaveSyncLastAt).toISOString()
        : null,
      lastRemoteFailure: config.failures[key] ?? null,
    });
  }

  games.sort(
    (left, right) =>
      Number(right.enabled) - Number(left.enabled) ||
      left.title.localeCompare(right.title)
  );

  return {
    enabled: config.enabled !== false,
    engineActive: runtime.engineActive,
    legacyRetired: runtime.legacyRetired,
    pluginActive: runtime.mode === "plugin" && runtime.providerActive,
    folderPath: selectedFolder,
    folderConfigured: Boolean(selectedFolder),
    folderAvailable: await folderSaveSyncBackend.isAvailable(selectedFolder),
    folderProvider: findFolderSuggestionProvider(
      folderSuggestions,
      selectedFolder
    ),
    folderSuggestions,
    games,
    enabledGameCount: games.filter((game) => game.enabled).length,
  };
};

const setCustomSavePath = async (
  shop: GameShop,
  objectId: string,
  rawSavePath: string | null
): Promise<void> => {
  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  if (!game) throw new Error("game/not-found-local");

  const overrideKey = getFreeSaveSyncOverrideKey(game);
  if (rawSavePath === null) {
    await Ludusavi.addCustomGame(overrideKey, null);
    return;
  }

  const savePath = path.resolve(rawSavePath);
  const stats = await fsp.stat(savePath);
  if (!stats.isDirectory() && !stats.isFile()) {
    throw new Error("save-sync/invalid-save-path");
  }
  const writable = await fsp
    .access(savePath, fs.constants.W_OK)
    .then(() => true)
    .catch(() => false);
  if (!writable) throw new Error("save-sync/save-path-not-writable");

  await Ludusavi.addCustomGame(overrideKey, savePath);
};

const setEnabled = async (
  shop: GameShop,
  objectId: string,
  enabled: boolean
) => {
  const store = getConfigStore();
  if (enabled) await store.setMasterEnabled(true);
  const entry = await store.getGame(shop, objectId);
  // Both stores are kept current even though one is authoritative in each
  // mode, so an explicit resume or a later plugin activation cannot bring back
  // an older folder or per-game choice.
  await store.setGame(shop, objectId, {
    enabled,
    ...(enabled ? {} : { pullBeforeLaunch: false }),
    settings: {
      ...(entry?.settings ?? {}),
      enabled,
      ...(enabled ? {} : { pullBeforeLaunch: false }),
    },
  });
  await updateGameRecord(levelKeys.game(shop, objectId), {
    freeSaveSyncEnabled: enabled,
    ...(enabled ? {} : { freeSaveSyncPullBeforeLaunch: false }),
  });
};

const setPullBeforeLaunch = async (
  shop: GameShop,
  objectId: string,
  pullBeforeLaunch: boolean
) => {
  const store = getConfigStore();
  const entry = await store.getGame(shop, objectId);
  await store.setGame(shop, objectId, {
    pullBeforeLaunch,
    settings: {
      ...(entry?.settings ?? {}),
      pullBeforeLaunch,
    },
  });
  await updateGameRecord(levelKeys.game(shop, objectId), {
    freeSaveSyncPullBeforeLaunch: pullBeforeLaunch,
  });
};

const getFolderSuggestions = async () => {
  const selectedFolder = await getSelectedFolder();
  const suggestions = discoverFreeSaveSyncFolders({
    platform: process.platform,
    homeDir: os.homedir(),
    env: process.env,
  });
  return {
    suggestions,
    selectedProvider: findFolderSuggestionProvider(suggestions, selectedFolder),
    folderConfigured: Boolean(selectedFolder),
    folderAvailable: await folderSaveSyncBackend.isAvailable(selectedFolder),
  };
};

const getGameSettings = async (
  shop: GameShop,
  objectId: string
): Promise<Record<string, PluginSettingValue>> => {
  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  if (!game) throw new Error("game/not-found-local");
  const config = await getGameConfig(game);
  return {
    ...(config.settings ?? {}),
    enabled: config.enabled === true,
    pullBeforeLaunch: config.pullBeforeLaunch === true,
  };
};

const setGameSettings = async (
  shop: GameShop,
  objectId: string,
  settings: Record<string, PluginSettingValue>
) => {
  const config = await getConfigStore().read();
  if (config.mode !== "plugin") {
    throw new Error("save-sync/plugin-inactive");
  }
  await getConfigStore().setGame(shop, objectId, { settings });
};

/**
 * Copies legacy launcher state into the plugin config exactly once. Called
 * when the plugin activates and again lazily when a game is first touched.
 */
export const migrateLegacySaveSyncConfig = async (): Promise<boolean> => {
  const store = getConfigStore();
  const config = await store.read();
  if (config.legacyMigratedAt) return true;

  const legacyFolder = await selectedFolderFromPreferences();
  const games: Array<{
    shop: GameShop;
    objectId: string;
    enabled?: boolean;
    pullBeforeLaunch?: boolean;
  }> = [];
  try {
    for await (const [, game] of gamesSublevel.iterator()) {
      if (
        game.freeSaveSyncEnabled === undefined &&
        game.freeSaveSyncPullBeforeLaunch === undefined
      ) {
        continue;
      }
      games.push({
        shop: game.shop,
        objectId: game.objectId,
        enabled: game.freeSaveSyncEnabled === true,
        pullBeforeLaunch: game.freeSaveSyncPullBeforeLaunch === true,
      });
    }
  } catch (error) {
    logger.warn(
      "GNF Sync legacy game migration could not enumerate games",
      error
    );
    // Do not mark the migration complete or retire the legacy manager: retry
    // on the next activation instead of silently dropping the user's choices.
    return false;
  }

  await store.migrateLegacy({ folderPath: legacyFolder, games });
  return true;
};

/**
 * Restores a newer snapshot from another PC before a launch. Opt-in per game;
 * the normal restore path keeps a safety snapshot and refuses a running game.
 */
export const runFreeSaveSyncBeforeLaunch = async (game: {
  shop: GameShop;
  objectId: string;
}) => {
  if (!SAVE_SYNC_SHIPPED) return;
  const runtime = await getSaveSyncRuntimeState();
  if (!runtime.engineActive) return;
  const record = await gamesSublevel.get(
    levelKeys.game(game.shop, game.objectId)
  );
  if (!record) return;
  const config = await getGameConfig(record);
  if (config.enabled !== true) return;
  if (await runProviderSaveHook("pre-launch-pull", game)) return;
  if (config.pullBeforeLaunch !== true) return;

  const selectedFolder = await getSelectedFolder();
  if (
    !selectedFolder ||
    !(await folderSaveSyncBackend.isAvailable(selectedFolder))
  ) {
    return;
  }
  const engine = createEngine(selectedFolder);
  const overview = await getOverview(game.shop, game.objectId);
  if (!overview.newerBackup || overview.gameRunning) return;

  try {
    const source = await resolveSaveSource(record);
    const winePrefix = Wine.getEffectivePrefixPath(
      record.winePrefixPath,
      game.objectId
    );
    const localChanged = await engine.hasLocalChangesSince({
      shop: game.shop,
      target: source.target,
      winePrefix,
      lastBackupAt: record.freeSaveSyncLastAt
        ? new Date(record.freeSaveSyncLastAt)
        : null,
    });
    if (localChanged) {
      logger.warn(
        "GNF Sync pre-launch pull skipped because local saves changed",
        { shop: game.shop, objectId: game.objectId }
      );
      return;
    }

    // The newest non-safety snapshot selected by `newerBackup` is the default
    // state. Restoring it is allowed only because the user explicitly opted
    // this game into pre-launch pull, and never when local saves changed.
    await engine.restoreSnapshot({
      shop: game.shop,
      objectId: game.objectId,
      target: source.target,
      winePrefix,
      backupId: overview.newerBackup.id,
      isRunning: false,
    });
    await updateGameRecord(levelKeys.game(game.shop, game.objectId), {
      freeSaveSyncLastAt: new Date(),
    });
    logger.info("GNF Sync pulled a newer snapshot before launch", {
      shop: game.shop,
      objectId: game.objectId,
      backupId: overview.newerBackup.id,
    });
  } catch (error) {
    logger.warn("GNF Sync pre-launch pull failed", error);
  }
};

const closeOnceGate = new SaveCloseOnceGate();

/**
 * Called after a game exits. Never allowed to interrupt shutdown or playtime
 * persistence: an unavailable sync folder just skips this snapshot.
 */
export const runFreeSaveSyncOnGameClose = async (game: {
  shop: GameShop;
  objectId: string;
  freeSaveSyncEnabled?: boolean;
  sessionToken?: string | null;
}) => {
  if (!SAVE_SYNC_SHIPPED) return;
  const runtime = await getSaveSyncRuntimeState();
  if (!runtime.engineActive) return;
  const record = await gamesSublevel.get(
    levelKeys.game(game.shop, game.objectId)
  );
  const config = record
    ? await getGameConfig(record)
    : { enabled: game.freeSaveSyncEnabled === true };
  if (config.enabled !== true) return;
  const gameKey = `${game.shop}:${game.objectId}`;
  if (!closeOnceGate.claim(game.sessionToken, gameKey)) {
    logger.info("GNF Sync close hook already ran for this session", {
      shop: game.shop,
      objectId: game.objectId,
    });
    return;
  }
  try {
    // Let the just-exited process release its save handles. The local save is
    // already on disk; this only delays the remote snapshot, never gameplay.
    await new Promise((resolve) => setTimeout(resolve, 400));
    if (await runProviderSaveHook("post-exit-backup", game)) return;
    try {
      await createBackup(game.shop, game.objectId, "After playing", {
        allowWhileRunning: true,
      });
    } catch (error) {
      logger.warn("GNF Sync on game close failed", error);
    }
  } finally {
    closeOnceGate.release(gameKey);
  }
};

export const FreeSaveSync = {
  getDashboard,
  getOverview,
  setMasterEnabled,
  resumeBuiltIn,
  testFolder,
  selectFolder,
  selectSuggestedFolder,
  setCustomSavePath,
  setEnabled,
  setPullBeforeLaunch,
  createBackup,
  restoreBackup,
  deleteBackup,
  getGameSettings,
  setGameSettings,
  getFolderSuggestions,
  getRuntimeState: getSaveSyncRuntimeState,
};

export const SAVE_SYNC_PLUGIN = {
  id: SAVE_SYNC_PLUGIN_ID,
  backend: folderSaveSyncBackend.kind,
};
