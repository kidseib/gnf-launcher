import { logger } from "@main/services/logger";
import { pluginService } from "@main/services/plugins/plugin-service";

import { readStoredItchApiKey } from "./itch-credentials.js";

import {
  ITCH_CREDENTIAL_KEY,
  ITCH_PLUGIN_ID,
  ITCH_PROVIDER_ID,
} from "../../../shared/plugins/itch.js";

export { ITCH_CREDENTIAL_KEY, ITCH_PLUGIN_ID };

export interface ItchPluginMigrationResult {
  seeded: boolean;
  credentialMigrated: boolean;
}

/**
 * Installs the bundled itch provider once and carries an existing encrypted
 * itch.io key into the plugin's own credential vault. The native key is kept:
 * the built-in provider remains the rollback path.
 */
export const migrateItchProviderToPlugin = async (
  bundledPluginRoot: string
): Promise<ItchPluginMigrationResult> => {
  await pluginService.seedBundledPlugins(bundledPluginRoot);
  const plugin = (await pluginService.list()).find(
    (entry) => entry.manifest.id === ITCH_PLUGIN_ID
  );
  if (!plugin) return { seeded: false, credentialMigrated: false };

  if (
    (await pluginService.getManagedIntegration(
      ITCH_PLUGIN_ID,
      ITCH_PROVIDER_ID
    )) !== "plugin"
  ) {
    return { seeded: true, credentialMigrated: false };
  }

  const apiKey = readStoredItchApiKey();
  if (!apiKey) return { seeded: true, credentialMigrated: false };

  try {
    const existing = await pluginService.getCredential(
      ITCH_PLUGIN_ID,
      ITCH_CREDENTIAL_KEY
    );
    if (existing) return { seeded: true, credentialMigrated: false };

    await pluginService.setCredential(
      ITCH_PLUGIN_ID,
      ITCH_CREDENTIAL_KEY,
      apiKey
    );
    logger.info("[itch] migrated the saved API key into the provider plugin");
    return { seeded: true, credentialMigrated: true };
  } catch (error) {
    // Secure storage can be unavailable in a headless environment. The plugin
    // import still works with a pasted key; never block startup for this.
    logger.warn("[itch] could not migrate the API key into the plugin", error);
    return { seeded: true, credentialMigrated: false };
  }
};
