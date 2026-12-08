import { pluginService } from "@main/services/plugins/plugin-service";
import { logger } from "@main/services/logger";
import type { PluginSettingValue } from "../../../shared/plugins/types";
import {
  SAVE_SYNC_PLUGIN_ID,
  type SaveSyncSettingsSummary,
} from "../../../shared/plugins/save-sync-settings";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";
import { SAVE_SYNC_SHIPPED } from "../../../shared/save-sync-feature";

const registerSaveSyncEvent = (...args: Parameters<typeof registerEvent>) => {
  if (SAVE_SYNC_SHIPPED) registerEvent(...args);
};

/**
 * The save-sync settings page.
 *
 * Per-game controls live in the game's options, which is right for a choice
 * that only affects one game. The provider's own settings (is sync on at all,
 * back up after playing, pull before launch, conflict policy, how many
 * snapshots to keep) apply to every game, so they belong in Settings where a
 * user can find them without opening a game first.
 *
 * The plugin owns those values; this only reads and writes them through the
 * same service the Extensions page uses, so there is one source of truth.
 */

const readSummary = async (): Promise<SaveSyncSettingsSummary> => {
  const [installed, extension, activeSaveProvider] = await Promise.all([
    pluginService.list(),
    pluginService.getSaveSyncExtensionInfo(),
    pluginService.getActiveSaveProviderId(),
  ]);
  const plugin = installed.find(
    (candidate) => candidate.manifest.id === SAVE_SYNC_PLUGIN_ID
  );

  if (!plugin) {
    return {
      pluginId: null,
      pluginName: null,
      pluginVersion: null,
      installed: false,
      enabled: false,
      active: false,
      definitions: [],
      values: {},
      otherProviderPluginId: activeSaveProvider,
    };
  }

  return {
    pluginId: plugin.manifest.id,
    pluginName: plugin.manifest.name,
    pluginVersion: plugin.manifest.version,
    installed: extension.installed,
    enabled: extension.enabled,
    active: extension.active,
    definitions: plugin.manifest.settings ?? [],
    values: await pluginService.getSettings(plugin.manifest.id),
    otherProviderPluginId:
      activeSaveProvider && activeSaveProvider !== plugin.manifest.id
        ? activeSaveProvider
        : null,
  };
};

const toSettingValues = (
  raw: Record<string, unknown>
): Record<string, PluginSettingValue> => {
  const values: Record<string, PluginSettingValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    // Plugin settings are text or booleans; the renderer renders a select
    // value as a string, so anything else is dropped rather than coerced.
    if (typeof value === "string" || typeof value === "boolean") {
      values[key] = value;
    }
  }
  return values;
};

const getSaveSyncSettings = async (event: Electron.IpcMainInvokeEvent) => {
  assertTrustedRendererSender(event, {
    errorMessage: "save-sync-ipc-untrusted",
  });
  return readSummary();
};

const setSaveSyncSettings = async (
  event: Electron.IpcMainInvokeEvent,
  values: unknown
) => {
  assertTrustedRendererSender(event, {
    errorMessage: "save-sync-ipc-untrusted",
  });
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    throw new Error("save-sync/invalid-settings");
  }
  const installed = await pluginService.list();
  if (!installed.some((plugin) => plugin.manifest.id === SAVE_SYNC_PLUGIN_ID)) {
    throw new Error(
      "GNF Sync is not installed. Install it from Settings → Extensions first."
    );
  }
  await pluginService.setSettings(
    SAVE_SYNC_PLUGIN_ID,
    toSettingValues(values as Record<string, unknown>)
  );
  logger.info("[save-sync] provider settings updated from Settings");
  return readSummary();
};

const setSaveSyncEnabled = async (
  event: Electron.IpcMainInvokeEvent,
  enabled: boolean
) => {
  assertTrustedRendererSender(event, {
    errorMessage: "save-sync-ipc-untrusted",
  });
  if (typeof enabled !== "boolean") {
    throw new Error("save-sync/invalid-settings");
  }
  const installed = await pluginService.list();
  const plugin = installed.find(
    (candidate) => candidate.manifest.id === SAVE_SYNC_PLUGIN_ID
  );
  if (!plugin) {
    throw new Error(
      "GNF Sync is not installed. Install it from Settings → Extensions first."
    );
  }
  // Enabling or disabling the provider only turns its own controls on and
  // off; Hydra Cloud and per-game choices are left exactly as they are.
  await pluginService.setEnabled(SAVE_SYNC_PLUGIN_ID, enabled);
  logger.info(`[save-sync] provider ${enabled ? "enabled" : "disabled"}`);
  return readSummary();
};

registerSaveSyncEvent("getSaveSyncSettings", getSaveSyncSettings);
registerSaveSyncEvent("setSaveSyncSettings", setSaveSyncSettings);
registerSaveSyncEvent("setSaveSyncEnabled", setSaveSyncEnabled);
