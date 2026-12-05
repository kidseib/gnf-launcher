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
  getFreeSaveSyncFolderPath,
  getFreeSaveSyncGameRoot,
  getFreeSaveSyncLudusaviName,
  getFreeSaveSyncOverrideKey,
  isFreeSaveSyncFolderAvailable,
  prepareFreeSaveSyncFolder,
  resolveFreeSaveSyncLudusaviTarget,
  validateBackupId,
} from "./free-save-sync-layout";
import {
  discoverFreeSaveSyncFolders,
  findFolderSuggestionProvider,
} from "./free-save-sync-folders";
import {
  findNewerRemoteBackup,
  getFreeSaveSyncMachineId,
} from "./free-save-sync-remote";
import type {
  FreeSaveSyncBackup,
  FreeSaveSyncOverview,
  GameShop,
  UserPreferences,
} from "@types";

interface BackupMetadata extends FreeSaveSyncBackup {
  version: 1;
  shop: GameShop;
  objectId: string;
  title: string;
  hostname: string;
  platform: string;
  winePrefixPath: string | null;
  safety?: boolean;
}

const getPreferences = () =>
  db.get<string, UserPreferences | null>(levelKeys.userPreferences, {
    valueEncoding: "json",
  });

const getSaveSyncMachineId = async (): Promise<string | null> => {
  const userData = SystemPath.getPath("userData");
  if (!userData) return null;
  return getFreeSaveSyncMachineId(userData).catch(() => null);
};

const getConfiguredFolder = async (): Promise<string | null> => {
  const preferences = await getPreferences();
  const selected = preferences?.saveSyncFolderPath;
  if (!selected) return null;
  return getFreeSaveSyncFolderPath(selected);
};

export const isFreeSaveSyncReadyForGame = async (game: {
  freeSaveSyncEnabled?: boolean;
}): Promise<boolean> => {
  if (game.freeSaveSyncEnabled !== true) return false;
  const selectedFolder = (await getPreferences())?.saveSyncFolderPath;
  return isFreeSaveSyncFolderAvailable(selectedFolder);
};

const ensureSyncFolder = async (folder: string) => {
  await fsp.mkdir(folder, { recursive: true });
  const writable = await fsp
    .access(folder, fs.constants.W_OK)
    .then(() => true)
    .catch(() => false);
  if (!writable) throw new Error("save-sync/folder-not-writable");
};

const gameRoot = getFreeSaveSyncGameRoot;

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

const readMetadata = async (
  directory: string
): Promise<BackupMetadata | null> => {
  try {
    const parsed = JSON.parse(
      await fsp.readFile(path.join(directory, "metadata.json"), "utf8")
    ) as Partial<BackupMetadata>;
    if (
      parsed.version !== 1 ||
      typeof parsed.id !== "string" ||
      typeof parsed.createdAt !== "string" ||
      typeof parsed.fileCount !== "number" ||
      typeof parsed.totalBytes !== "number"
    ) {
      return null;
    }
    return parsed as BackupMetadata;
  } catch {
    return null;
  }
};

const toSummary = (metadata: BackupMetadata): FreeSaveSyncBackup => ({
  id: metadata.id,
  createdAt: metadata.createdAt,
  label: metadata.label,
  fileCount: metadata.fileCount,
  totalBytes: metadata.totalBytes,
  hostname: metadata.hostname,
  platform: metadata.platform,
  machineId: metadata.machineId ?? null,
  ...(metadata.safety ? { safety: true } : {}),
});

const listBackups = async (
  folder: string,
  shop: GameShop,
  objectId: string
): Promise<FreeSaveSyncBackup[]> => {
  const root = gameRoot(folder, shop, objectId);
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }

  const backups: FreeSaveSyncBackup[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      validateBackupId(entry.name);
    } catch {
      continue;
    }
    const metadata = await readMetadata(path.join(root, entry.name));
    if (metadata) backups.push(toSummary(metadata));
  }
  return backups.sort((left, right) => right.id.localeCompare(left.id));
};

const countBackupFiles = (
  backup: Awaited<ReturnType<typeof Ludusavi.backupGame>>
) =>
  Object.values(backup.games).reduce(
    (total, game) => total + Object.keys(game.files).length,
    0
  );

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
  const folder = await getConfiguredFolder();
  if (!folder) throw new Error("save-sync/folder-not-configured");
  if (!options.allowWhileRunning && isGameRunning(objectId, shop)) {
    throw new Error("save-sync/game-running");
  }
  await ensureSyncFolder(folder);

  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  if (!game) throw new Error("game/not-found-local");
  const { target: ludusaviName } = await resolveSaveSource(game);
  const winePrefix = Wine.getEffectivePrefixPath(game.winePrefixPath, objectId);
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const directory = path.join(gameRoot(folder, shop, objectId), id);
  await fsp.mkdir(directory, { recursive: true });

  try {
    const result = await Ludusavi.backupGame(
      shop,
      ludusaviName,
      directory,
      winePrefix
    );
    const fileCount = countBackupFiles(result);
    if (fileCount === 0) {
      throw new Error("save-sync/no-saves");
    }

    const machineId = await getSaveSyncMachineId();
    const metadata: BackupMetadata = {
      version: 1,
      id,
      createdAt: new Date().toISOString(),
      label: label?.trim().slice(0, 200) || "Manual backup",
      fileCount,
      totalBytes: result.overall.processedBytes,
      hostname: os.hostname(),
      platform: process.platform,
      machineId,
      safety: options.safety === true,
      shop,
      objectId,
      title: game.title,
      winePrefixPath: winePrefix ?? null,
    };
    await fsp.writeFile(
      path.join(directory, "metadata.json"),
      JSON.stringify(metadata, null, 2)
    );
    await updateGameRecord(levelKeys.game(shop, objectId), {
      freeSaveSyncLastAt: new Date(metadata.createdAt),
    });
    return toSummary(metadata);
  } catch (error) {
    await fsp.rm(directory, { recursive: true, force: true }).catch(() => {});
    if (!options.quiet) logger.warn("Free save sync backup failed", error);
    throw error;
  }
};

const restoreBackup = async (
  shop: GameShop,
  objectId: string,
  backupId: string
): Promise<FreeSaveSyncBackup> => {
  const folder = await getConfiguredFolder();
  if (!folder) throw new Error("save-sync/folder-not-configured");
  if (isGameRunning(objectId, shop)) throw new Error("save-sync/game-running");
  const id = validateBackupId(backupId);
  const directory = path.join(gameRoot(folder, shop, objectId), id);
  const metadata = await readMetadata(directory);
  if (!metadata) throw new Error("save-sync/backup-not-found");

  // Always keep the current state before overwriting anything. If the current
  // save set is empty (fresh install), there is nothing to protect.
  await createBackup(shop, objectId, "Before restore", {
    quiet: true,
    safety: true,
  }).catch((error) => {
    if (!(error instanceof Error) || !error.message.includes("no-saves")) {
      throw error;
    }
  });

  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  // Snapshot metadata records the source prefix for diagnostics. Restoring
  // must target this machine's prefix so a cross-OS snapshot still works.
  const winePrefix = Wine.getEffectivePrefixPath(
    game?.winePrefixPath,
    objectId
  );
  const target = game
    ? (await resolveSaveSource(game)).target
    : getFreeSaveSyncLudusaviName({ shop, objectId });
  await Ludusavi.restoreGame(shop, target, directory, winePrefix);
  // Restored files get fresh mtimes. Record the restore as the local save
  // state so the next pull-enabled launch does not mistake those mtimes for
  // unsnapshotted local progress.
  await updateGameRecord(levelKeys.game(shop, objectId), {
    freeSaveSyncLastAt: new Date(),
  });
  return toSummary(metadata);
};

const deleteBackup = async (
  shop: GameShop,
  objectId: string,
  backupId: string
): Promise<void> => {
  const folder = await getConfiguredFolder();
  if (!folder) throw new Error("save-sync/folder-not-configured");
  const id = validateBackupId(backupId);
  const directory = path.join(gameRoot(folder, shop, objectId), id);
  await fsp.rm(directory, { recursive: true, force: true });
};

const getOverview = async (
  shop: GameShop,
  objectId: string
): Promise<FreeSaveSyncOverview> => {
  const preferences = await getPreferences();
  const selectedFolder = preferences?.saveSyncFolderPath ?? null;
  const folder = selectedFolder
    ? getFreeSaveSyncFolderPath(selectedFolder)
    : null;
  const game = await gamesSublevel.get(levelKeys.game(shop, objectId));
  const backups = folder ? await listBackups(folder, shop, objectId) : [];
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
  const machineId = await getSaveSyncMachineId();
  const newerBackup = findNewerRemoteBackup(
    backups,
    localLastBackupAt,
    os.hostname(),
    machineId
  );

  const enabled = game?.freeSaveSyncEnabled === true;
  const folderAvailable = isFreeSaveSyncFolderAvailable(selectedFolder);

  return {
    folderPath: folder,
    folderConfigured: Boolean(selectedFolder),
    folderAvailable,
    folderSuggestions,
    folderProvider: findFolderSuggestionProvider(
      folderSuggestions,
      selectedFolder
    ),
    enabled,
    pullBeforeLaunch: enabled && game?.freeSaveSyncPullBeforeLaunch === true,
    ludusaviName,
    customSavePath: source?.customSavePath ?? null,
    lastBackupAt: game?.freeSaveSyncLastAt
      ? new Date(game.freeSaveSyncLastAt).toISOString()
      : (backups[0]?.createdAt ?? null),
    newerBackup,
    backups,
    gameRunning: isGameRunning(objectId, shop),
    nativeCloudWarning: enabled
      ? !folderAvailable
        ? "GNF Sync is on, but its folder is unavailable. Hydra Cloud automatic sync will resume until the folder is reconnected; restore from a snapshot when it is back."
        : shop === "steam" || shop === "epic"
          ? "Hydra Cloud automatic sync is paused for this game while GNF Sync is on. Your Steam or Epic client may still sync it; keep only one automatic save system enabled there. Manual Hydra Cloud actions stay available."
          : "Hydra Cloud automatic sync is paused for this game while GNF Sync is on. Manual Hydra Cloud actions stay available."
      : shop === "steam" || shop === "epic"
        ? "Your Steam or Epic client may also sync this game. Keep only one save system enabled for it."
        : null,
  };
};

const selectFolder = async (rawFolderPath: string): Promise<void> => {
  const resolved = path.resolve(rawFolderPath);
  await prepareFreeSaveSyncFolder(resolved);
  const preferences = (await getPreferences()) ?? {};
  await db.put<string, UserPreferences>(
    levelKeys.userPreferences,
    { ...preferences, saveSyncFolderPath: resolved },
    { valueEncoding: "json" }
  );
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
  await updateGameRecord(levelKeys.game(shop, objectId), {
    freeSaveSyncEnabled: enabled,
    ...(enabled ? {} : { freeSaveSyncPullBeforeLaunch: false }),
  });
};

const hasLocalSaveChangesSince = async ({
  shop,
  target,
  winePrefix,
  lastBackupAt,
}: {
  shop: GameShop;
  target: string;
  winePrefix: string | null;
  lastBackupAt: Date | null;
}): Promise<boolean> => {
  if (!lastBackupAt) return false;

  const preview = await Ludusavi.getBackupPreview(shop, target, winePrefix);
  if (!preview) return true;

  const saveFiles = Object.values(preview.games).flatMap((game) =>
    Object.keys(game.files)
  );
  let newestMtime = 0;
  await Promise.all(
    saveFiles.map(async (filePath) => {
      const stats = await fsp.stat(filePath).catch(() => null);
      if (stats) newestMtime = Math.max(newestMtime, stats.mtimeMs);
    })
  );

  // File timestamps can land a moment before the metadata write. A one-second
  // tolerance avoids treating the just-completed backup as a local conflict.
  return newestMtime > lastBackupAt.getTime() + 1000;
};

const setPullBeforeLaunch = async (
  shop: GameShop,
  objectId: string,
  pullBeforeLaunch: boolean
) => {
  await updateGameRecord(levelKeys.game(shop, objectId), {
    freeSaveSyncPullBeforeLaunch: pullBeforeLaunch,
  });
};

/**
 * Restores a newer snapshot from another PC before a launch. This only runs
 * when the user opted in for this game; the normal restore path keeps a
 * safety snapshot and refuses to overwrite a running game.
 */
export const runFreeSaveSyncBeforeLaunch = async (game: {
  shop: GameShop;
  objectId: string;
}) => {
  const record = await gamesSublevel.get(
    levelKeys.game(game.shop, game.objectId)
  );
  if (!record?.freeSaveSyncEnabled || !record.freeSaveSyncPullBeforeLaunch) {
    return;
  }

  const overview = await getOverview(game.shop, game.objectId);
  if (!overview.newerBackup || overview.gameRunning) return;

  try {
    const source = await resolveSaveSource(record);
    const winePrefix = Wine.getEffectivePrefixPath(
      record.winePrefixPath,
      game.objectId
    );
    const localChanged = await hasLocalSaveChangesSince({
      shop: game.shop,
      target: source.target,
      winePrefix,
      lastBackupAt: record.freeSaveSyncLastAt
        ? new Date(record.freeSaveSyncLastAt)
        : null,
    });
    if (localChanged) {
      logger.warn(
        "Free save sync pre-launch pull skipped because local saves changed",
        { shop: game.shop, objectId: game.objectId }
      );
      return;
    }

    await restoreBackup(game.shop, game.objectId, overview.newerBackup.id);
    logger.info("Free save sync pulled a newer snapshot before launch", {
      shop: game.shop,
      objectId: game.objectId,
      backupId: overview.newerBackup.id,
    });
  } catch (error) {
    logger.warn("Free save sync pre-launch pull failed", error);
  }
};

/**
 * Called after a game exits. Never allowed to interrupt shutdown or playtime
 * persistence: an unavailable sync folder just skips this snapshot.
 */
export const runFreeSaveSyncOnGameClose = async (game: {
  shop: GameShop;
  objectId: string;
  freeSaveSyncEnabled?: boolean;
}) => {
  if (!game.freeSaveSyncEnabled) return;
  try {
    await createBackup(game.shop, game.objectId, "After playing", {
      allowWhileRunning: true,
    });
  } catch (error) {
    logger.warn("Free save sync on game close failed", error);
  }
};

export const FreeSaveSync = {
  getOverview,
  selectFolder,
  selectSuggestedFolder,
  setCustomSavePath,
  setEnabled,
  setPullBeforeLaunch,
  createBackup,
  restoreBackup,
  deleteBackup,
};
