import type { PluginSettingDefinition, PluginSettingValue } from "./types.js";
import type { GameShop } from "../../types/game.types.js";
import type { SaveSyncState } from "./save-sync-state.js";

/** Id of the signed save provider published in GNF Extensions. */
export const SAVE_SYNC_PLUGIN_ID = "gg.gamesnotfound.sync";

/**
 * What Settings → Save sync shows. Shared so the main process can build it and
 * the renderer can type it without reaching into main-process modules.
 */
export interface SaveSyncSettingsSummary {
  /** Id of the plugin that owns save sync, or null when none is installed. */
  pluginId: string | null;
  pluginName: string | null;
  pluginVersion: string | null;
  installed: boolean;
  enabled: boolean;
  /** The plugin is enabled and registered as the save provider. */
  active: boolean;
  definitions: PluginSettingDefinition[];
  values: Record<string, PluginSettingValue>;
  /** A save provider that is not the GNF Sync package, when one is active. */
  otherProviderPluginId: string | null;
}

export interface SaveSyncDashboardGame {
  shop: GameShop;
  objectId: string;
  title: string;
  enabled: boolean;
  pullBeforeLaunch: boolean;
  lastBackupAt: string | null;
  /** Set when the last automatic/manual snapshot never reached the folder. */
  lastRemoteFailure: { at: string; reason: string } | null;
}

/**
 * Everything Settings → Save sync needs in one read: the master switch, the
 * selected location and the per-game choices that already exist in the
 * launcher/plugin binding records.
 */
export interface SaveSyncDashboard {
  /**
   * The same derived ownership state the per-game panel renders. Both surfaces
   * must read this object rather than recomputing labels from raw flags.
   */
  state: SaveSyncState;
  folderPath: string | null;
  folderConfigured: boolean;
  folderAvailable: boolean;
  folderProvider: string | null;
  folderSuggestions: Array<{
    id: string;
    provider: string;
    label: string;
    path: string;
  }>;
  games: SaveSyncDashboardGame[];
  enabledGameCount: number;
}

export interface SaveSyncLocationTest {
  ok: boolean;
  folderPath: string;
  rootPath: string | null;
  provider: string | null;
  reason:
    | "ok"
    | "not-found"
    | "not-a-directory"
    | "not-writable"
    | "read-back-failed"
    | "unknown";
  message: string;
}
