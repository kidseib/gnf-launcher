import { WindowManager, logger } from "@main/services";
import { pluginService } from "@main/services/plugins/plugin-service";
import { ensureButlerExecutable } from "@main/services/itch/butler-manager";
import {
  clearStoredItchApiKey,
  hasStoredItchApiKey,
  readStoredItchApiKey,
  storeItchApiKey,
} from "@main/services/itch/itch-credentials";
import {
  importItchLibraryWithButler,
  isItchObjectId,
  launchItchGame,
  normalizeItchObjectId,
  runItchLegacyMigration,
} from "@main/services/itch";
import {
  ITCH_CREDENTIAL_KEY,
  ITCH_PLUGIN_ID,
} from "../../../shared/plugins/itch.js";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

let activeImport: AbortController | null = null;

const getActiveItchPlugin = async () => {
  const active = await pluginService
    .findActiveProviderForShop("itch", undefined, ITCH_PLUGIN_ID)
    .catch(() => null);
  return active?.plugin.manifest.id === ITCH_PLUGIN_ID ? active : null;
};

registerEvent(
  "importItchLibrary",
  async (event, key: unknown, remember: unknown) => {
    assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });

    const typedKey =
      typeof key === "string" && key.length <= 1024 ? key.trim() : "";
    const apiKey = typedKey || readStoredItchApiKey() || "";

    if (!apiKey) throw new Error("Enter an itch.io API key and try again.");
    if (activeImport) throw new Error("An itch.io import is already running.");

    const controller = new AbortController();
    activeImport = controller;

    try {
      // Idempotent, and it guarantees the import never writes a legacy key.
      await runItchLegacyMigration();

      const plugin = await getActiveItchPlugin();
      if (plugin) {
        const storedKey = typedKey ? null : readStoredItchApiKey();
        const credentialValue = typedKey || storedKey;
        try {
          const result = await pluginService.importProvider(
            plugin.plugin.manifest.id,
            plugin.provider.id,
            {
              ...(credentialValue
                ? {
                    credential: {
                      key: ITCH_CREDENTIAL_KEY,
                      value: credentialValue,
                      // A saved key should remain available for background
                      // refresh; a one-shot pasted key is removed afterwards.
                      persist: remember === true || Boolean(storedKey),
                    },
                  }
                : {}),
              signal: controller.signal,
            }
          );

          if (remember === true && typedKey) {
            await storeItchApiKey(typedKey).catch((error) => {
              logger.warn("[itch] could not store the API key securely", error);
            });
          }

          return {
            added: result.added,
            updated: result.updated,
            owned: result.total,
            installed: result.installed,
            usedStoredKey: !typedKey,
          };
        } catch (error) {
          if (controller.signal.aborted) {
            logger.info("[itch] plugin import cancelled by the user");
            return null;
          }
          // The native path remains the rollback for a disabled, incompatible
          // or broken provider plugin. The library merge is identical.
          logger.warn(
            "[itch] plugin import failed; falling back to the built-in provider",
            error
          );
        }
      }

      const executable = await ensureButlerExecutable();
      const result = await importItchLibraryWithButler({
        apiKey,
        butlerExecutable: executable,
        signal: controller.signal,
        onProgress: (progress) =>
          WindowManager.sendToAppWindows("on-itch-import-progress", progress),
      });

      if (remember === true && typedKey) {
        await storeItchApiKey(typedKey).catch((error) => {
          logger.warn("[itch] could not store the API key securely", error);
        });
      }

      return {
        added: result.added,
        updated: result.updated,
        owned: result.owned,
        installed: result.installed,
        usedStoredKey: !typedKey,
      };
    } catch (error) {
      if (controller.signal.aborted) {
        logger.info("[itch] import cancelled by the user");
        return null;
      }

      logger.error("[itch] import failed", error);
      const message = error instanceof Error ? error.message : "";
      if (message.includes("itch-butler-timeout")) {
        throw new Error(
          "The itch.io import took too long. Check your connection and try again; large libraries can take a few minutes."
        );
      }
      if (
        message.startsWith("itch-butler") ||
        /spawn .* ENOENT|ENOENT.*spawn/i.test(message)
      ) {
        throw new Error(
          "Hydra could not set up the official itch.io Butler tool automatically. Check your connection, then retry. If the itch.io app is already installed, make sure it has been launched once."
        );
      }
      if (message.includes("itch-login") || message.includes("401")) {
        throw new Error(
          "itch.io rejected that API key. Create a fresh key at itch.io → Settings → API keys, or remove the saved key and paste a new one."
        );
      }
      throw new Error(
        "Could not import itch.io games. Check the API key and your connection, then try again."
      );
    } finally {
      activeImport = null;
    }
  }
);

registerEvent("hasStoredItchApiKey", async (event) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  if (hasStoredItchApiKey()) return true;

  const plugin = await getActiveItchPlugin().catch(() => null);
  if (!plugin) return false;
  return Boolean(
    await pluginService
      .getCredential(plugin.plugin.manifest.id, ITCH_CREDENTIAL_KEY)
      .catch(() => null)
  );
});

registerEvent("clearStoredItchApiKey", async (event) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  await clearStoredItchApiKey();
  const plugin = await getActiveItchPlugin().catch(() => null);
  if (plugin) {
    await pluginService
      .deleteCredential(plugin.plugin.manifest.id, ITCH_CREDENTIAL_KEY)
      .catch(() => {});
  }
});

registerEvent("cancelItchImport", async (event) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });

  if (!activeImport) return false;

  activeImport.abort();
  return true;
});

registerEvent("openItchGame", async (event, objectId: unknown) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });

  if (typeof objectId !== "string") throw new Error("Invalid itch.io game.");

  const normalized = normalizeItchObjectId(objectId);

  if (!isItchObjectId(normalized)) throw new Error("Invalid itch.io game.");

  // Disabling the provider plugin stops its integration; the native installer
  // here must not silently take over the store the user turned off.
  if (
    (await pluginService.getProviderShopOwnership("itch")) === "plugin-disabled"
  ) {
    throw new Error("plugin/provider-disabled");
  }

  const plugin = await getActiveItchPlugin().catch(() => null);
  if (plugin) {
    const provider = plugin.provider;
    if (provider.actions?.includes("launch")) {
      try {
        const result = await pluginService.runProviderAction(
          plugin.plugin.manifest.id,
          provider.id,
          "launch",
          normalized
        );
        if (result.kind === "launch" || result.kind === "external") return;
      } catch (error) {
        logger.warn(
          "[itch] plugin launch failed; using the built-in launcher",
          error
        );
      }
    }
  }

  await launchItchGame(normalized);
});
