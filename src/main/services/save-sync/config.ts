import fsp from "node:fs/promises";
import path from "node:path";

import type { GameShop } from "@types";
import type {
  PluginSaveBackend,
  PluginSettingValue,
} from "../../../shared/plugins/types";

/** The optional, independently installable GNF Sync plugin. */
export const SAVE_SYNC_PLUGIN_ID = "gg.gamesnotfound.sync";
export const SAVE_SYNC_PROVIDER_ID = "gg.gamesnotfound.sync.provider";

/**
 * `legacy` keeps the pre-plugin in-launcher behaviour. Once the plugin is
 * installed and activated the mode becomes `plugin` and stays there: removing
 * the plugin must not silently resurrect the retired launcher-managed sync.
 */
export type SaveSyncMode = "legacy" | "plugin" | "disabled";

export interface SaveSyncGameConfig {
  enabled?: boolean;
  pullBeforeLaunch?: boolean;
  settings?: Record<string, PluginSettingValue>;
}

export interface SaveSyncFailure {
  at: string;
  reason: string;
}

export interface SaveSyncPluginConfig {
  version: 1;
  /** Master switch for the built-in engine and its background hooks. */
  enabled: boolean;
  mode: SaveSyncMode;
  pluginId: string | null;
  backend: PluginSaveBackend;
  folderPath: string | null;
  games: Record<string, SaveSyncGameConfig>;
  /**
   * Global GNF Sync settings kept outside the plugin storage, so uninstalling
   * the plugin does not discard the user's configuration.
   */
  providerSettings: Record<string, PluginSettingValue>;
  /** Last snapshot attempt per game that did not reach the folder. */
  failures: Record<string, SaveSyncFailure>;
  /** When legacy launcher settings were copied into this config. */
  legacyMigratedAt: string | null;
  /** Set the first time the plugin activates; never cleared by uninstall. */
  legacyRetiredAt: string | null;
  updatedAt: string;
}

export const saveSyncGameKey = (shop: GameShop, objectId: string) =>
  `${shop}:${objectId}`;

const emptyConfig = (): SaveSyncPluginConfig => ({
  version: 1,
  enabled: true,
  mode: "legacy",
  pluginId: null,
  backend: "folder",
  folderPath: null,
  games: {},
  providerSettings: {},
  failures: {},
  legacyMigratedAt: null,
  legacyRetiredAt: null,
  updatedAt: new Date().toISOString(),
});

const normalize = (value: unknown): SaveSyncPluginConfig => {
  const base = emptyConfig();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const source = value as Partial<SaveSyncPluginConfig>;
  const games: Record<string, SaveSyncGameConfig> = {};
  if (source.games && typeof source.games === "object") {
    for (const [key, entry] of Object.entries(source.games)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      games[key] = {
        ...(typeof entry.enabled === "boolean"
          ? { enabled: entry.enabled }
          : {}),
        ...(typeof entry.pullBeforeLaunch === "boolean"
          ? { pullBeforeLaunch: entry.pullBeforeLaunch }
          : {}),
        ...(entry.settings && typeof entry.settings === "object"
          ? { settings: entry.settings as Record<string, PluginSettingValue> }
          : {}),
      };
    }
  }
  const providerSettings: Record<string, PluginSettingValue> = {};
  if (source.providerSettings && typeof source.providerSettings === "object") {
    for (const [key, entry] of Object.entries(source.providerSettings)) {
      if (typeof entry === "string" || typeof entry === "boolean") {
        providerSettings[key] = entry;
      }
    }
  }
  const failures: Record<string, SaveSyncFailure> = {};
  if (source.failures && typeof source.failures === "object") {
    for (const [key, entry] of Object.entries(source.failures)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const failure = entry as Partial<SaveSyncFailure>;
      if (
        typeof failure.at === "string" &&
        typeof failure.reason === "string"
      ) {
        failures[key] = {
          at: failure.at,
          reason: failure.reason.slice(0, 500),
        };
      }
    }
  }
  return {
    version: 1,
    enabled: source.enabled !== false,
    mode:
      source.mode === "plugin" || source.mode === "disabled"
        ? source.mode
        : "legacy",
    pluginId: typeof source.pluginId === "string" ? source.pluginId : null,
    backend: source.backend === "folder" ? "folder" : "folder",
    folderPath:
      typeof source.folderPath === "string" ? source.folderPath : null,
    games,
    providerSettings,
    failures,
    legacyMigratedAt:
      typeof source.legacyMigratedAt === "string"
        ? source.legacyMigratedAt
        : null,
    legacyRetiredAt:
      typeof source.legacyRetiredAt === "string"
        ? source.legacyRetiredAt
        : null,
    updatedAt:
      typeof source.updatedAt === "string" ? source.updatedAt : base.updatedAt,
  };
};

/**
 * Persists GNF Sync plugin ownership separately from plugin storage so the
 * engine can read it without importing the plugin service. The active provider
 * is runtime state: a restart must re-activate through the plugin lifecycle.
 */
export class SaveSyncConfigStore {
  private cache: SaveSyncPluginConfig | null = null;
  private activePluginId: string | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly baseDirectory: string) {}

  private get filePath() {
    return path.join(this.baseDirectory, "save-sync", "config.json");
  }

  async read(): Promise<SaveSyncPluginConfig> {
    if (this.cache) return this.cache;
    try {
      const parsed = JSON.parse(await fsp.readFile(this.filePath, "utf8"));
      this.cache = normalize(parsed);
    } catch {
      this.cache = emptyConfig();
    }
    return this.cache;
  }

  private async persist(next: SaveSyncPluginConfig) {
    this.cache = next;
    this.writeChain = this.writeChain.then(async () => {
      await fsp.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.${process.pid}.tmp`;
      await fsp.writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, {
        mode: 0o600,
      });
      await fsp.rename(temporary, this.filePath);
    });
    await this.writeChain;
  }

  async update(
    patch: Partial<SaveSyncPluginConfig>
  ): Promise<SaveSyncPluginConfig> {
    const current = await this.read();
    const next = normalize({
      ...current,
      ...patch,
      games: patch.games ?? current.games,
      updatedAt: new Date().toISOString(),
    });
    await this.persist(next);
    return next;
  }

  /** Marks the plugin as the owner and retires the legacy launcher path. */
  async activatePlugin(
    pluginId: string,
    backend: PluginSaveBackend = "folder"
  ): Promise<SaveSyncPluginConfig> {
    const current = await this.read();
    const now = new Date().toISOString();
    const next = await this.update({
      mode: "plugin",
      pluginId,
      backend,
      legacyRetiredAt: current.legacyRetiredAt ?? now,
    });
    this.activePluginId = pluginId;
    return next;
  }

  /**
   * Stops the engine but keeps `mode: "plugin"`. The retirement guard means a
   * removed or disabled plugin does not fall back to legacy auto-sync.
   */
  async deactivatePlugin(): Promise<SaveSyncPluginConfig> {
    this.activePluginId = null;
    const current = await this.read();
    return this.update({ pluginId: null, mode: current.mode });
  }

  /**
   * Explicit recovery from a retired plugin. This is never automatic: a user
   * who removes the extension sees a paused state and chooses built-in sync.
   */
  async resumeBuiltIn(): Promise<SaveSyncPluginConfig> {
    this.activePluginId = null;
    return this.update({ mode: "legacy", pluginId: null });
  }

  /** Runtime activation; persisted mode is not enough after a restart. */
  setRuntimeActive(pluginId: string | null) {
    this.activePluginId = pluginId;
  }

  isProviderActive(): boolean {
    return this.activePluginId === SAVE_SYNC_PLUGIN_ID;
  }

  async isLegacyRetired(): Promise<boolean> {
    const config = await this.read();
    return config.mode === "plugin" && config.legacyRetiredAt !== null;
  }

  async setFolder(folderPath: string | null) {
    return this.update({ folderPath });
  }

  async setMasterEnabled(enabled: boolean) {
    return this.update({ enabled });
  }

  async recordFailure(shop: GameShop, objectId: string, reason: string) {
    const key = saveSyncGameKey(shop, objectId);
    return this.update({
      failures: {
        ...(await this.read()).failures,
        [key]: { at: new Date().toISOString(), reason: reason.slice(0, 500) },
      },
    });
  }

  async clearFailure(shop: GameShop, objectId: string) {
    const key = saveSyncGameKey(shop, objectId);
    const failures = { ...(await this.read()).failures };
    if (!(key in failures)) return this.read();
    delete failures[key];
    return this.update({ failures });
  }

  async getProviderSettings(): Promise<Record<string, PluginSettingValue>> {
    return (await this.read()).providerSettings;
  }

  async setProviderSettings(
    providerSettings: Record<string, PluginSettingValue>
  ): Promise<SaveSyncPluginConfig> {
    return this.update({ providerSettings });
  }

  async getGame(
    shop: GameShop,
    objectId: string
  ): Promise<SaveSyncGameConfig | null> {
    const config = await this.read();
    return config.games[saveSyncGameKey(shop, objectId)] ?? null;
  }

  async setGame(shop: GameShop, objectId: string, patch: SaveSyncGameConfig) {
    const config = await this.read();
    const key = saveSyncGameKey(shop, objectId);
    const current = config.games[key] ?? {};
    return this.update({
      games: {
        ...config.games,
        [key]: {
          ...current,
          ...patch,
          ...(patch.settings
            ? { settings: { ...current.settings, ...patch.settings } }
            : {}),
        },
      },
    });
  }

  /**
   * Copies legacy launcher state without deleting it. Existing plugin values
   * win, so a second run or a later reinstall never overwrites user changes.
   */
  async migrateLegacy(input: {
    folderPath?: string | null;
    games?: Array<{
      shop: GameShop;
      objectId: string;
      enabled?: boolean;
      pullBeforeLaunch?: boolean;
    }>;
  }): Promise<SaveSyncPluginConfig> {
    const current = await this.read();
    if (current.legacyMigratedAt) return current;

    const games = { ...current.games };
    for (const game of input.games ?? []) {
      const key = saveSyncGameKey(game.shop, game.objectId);
      if (games[key]) continue;
      games[key] = {
        ...(typeof game.enabled === "boolean" ? { enabled: game.enabled } : {}),
        ...(typeof game.pullBeforeLaunch === "boolean"
          ? { pullBeforeLaunch: game.pullBeforeLaunch }
          : {}),
        settings: {
          ...(typeof game.enabled === "boolean"
            ? { enabled: game.enabled }
            : {}),
          ...(typeof game.pullBeforeLaunch === "boolean"
            ? { pullBeforeLaunch: game.pullBeforeLaunch }
            : {}),
        },
      };
    }

    return this.update({
      folderPath: current.folderPath ?? input.folderPath ?? null,
      games,
      legacyMigratedAt: new Date().toISOString(),
    });
  }
}

const stores = new Map<string, SaveSyncConfigStore>();

/** One store per profile directory; callers pass the launcher userData path. */
export const getSaveSyncConfigStore = (
  baseDirectory: string
): SaveSyncConfigStore => {
  const existing = stores.get(baseDirectory);
  if (existing) return existing;
  const store = new SaveSyncConfigStore(baseDirectory);
  stores.set(baseDirectory, store);
  return store;
};

/** Test seam: replaces the cached store for a profile directory. */
export const setSaveSyncConfigStoreForTests = (
  baseDirectory: string,
  store: SaveSyncConfigStore | null
) => {
  if (store) stores.set(baseDirectory, store);
  else stores.delete(baseDirectory);
};
