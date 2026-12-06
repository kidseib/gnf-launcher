import type { PluginSettingDefinition, PluginSettingValue } from "./types.js";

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
