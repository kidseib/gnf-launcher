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
  ITCH_PROVIDER_ID,
} from "../../../shared/plugins/itch.js";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

let activeImport: AbortController | null = null;

const getItchMode = () =>
  pluginService.getManagedIntegration(ITCH_PLUGIN_ID, ITCH_PROVIDER_ID);

registerEvent(
  "importItchLibrary",
  async (event, key: unknown, remember: unknown) => {
    assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });

    const typedKey =
      typeof key === "string" && key.length <= 1024 ? key.trim() : "";
    if (activeImport) throw new Error("An itch.io import is already running.");

    const controller = new AbortController();
    activeImport = controller;

    try {
      const ownership = await pluginService.getProviderShopOwnership("itch");
      if (ownership === "plugin-disabled")
        throw new Error("plugin/itch-unavailable");
      const mode = await getItchMode();
      const storedKey = typedKey ? null : readStoredItchApiKey();
      const pluginKey =
        mode === "plugin" && !typedKey
          ? await pluginService
              .getCredential(ITCH_PLUGIN_ID, ITCH_CREDENTIAL_KEY)
              .catch(() => null)
          : null;
      const apiKey = typedKey || pluginKey || storedKey;
      if (!apiKey) throw new Error("itch/not-authenticated");

      await runItchLegacyMigration();
      if (mode === "plugin") {
        const result = await pluginService.importProvider(
          ITCH_PLUGIN_ID,
          ITCH_PROVIDER_ID,
          {
            ...(pluginKey
              ? {}
              : {
                  credential: {
                    key: ITCH_CREDENTIAL_KEY,
                    value: apiKey,
                    persist:
                      (remember === true && Boolean(typedKey)) ||
                      Boolean(storedKey),
                  },
                }),
            signal: controller.signal,
          }
        );
        if (remember === true && typedKey) {
          await storeItchApiKey(typedKey).catch((error) => {
            logger.warn("[itch] could not save the rollback credential", error);
          });
        }
        return {
          added: result.added,
          updated: result.updated,
          owned: result.total,
          installed: result.installed,
          usedStoredKey: !typedKey,
        };
      }

      const executable = await ensureButlerExecutable(controller.signal);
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
      if (message === "itch/not-authenticated") {
        throw new Error("Enter an itch.io API key and try again.");
      }
      if (
        message.startsWith("provider-cancelled:") ||
        /^plugin\/(itch-unavailable|disabled|not-installed|host-stopped|provider-unavailable|publisher-key-)/.test(
          message
        )
      ) {
        throw new Error(
          "The itch.io plugin is unavailable. Check its status in Settings → Plugins."
        );
      }
      if (message.includes("secure-storage-unavailable")) {
        throw new Error("itch/secure-storage-unavailable");
      }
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
          "GNF could not set up the official itch.io Butler tool automatically. Check your connection, then retry. If the itch.io app is already installed, make sure it has been launched once."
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
  const ownership = await pluginService.getProviderShopOwnership("itch");
  if (ownership === "plugin-disabled") return false;
  const mode = await getItchMode();
  if (hasStoredItchApiKey()) return true;
  if (mode !== "plugin") return false;
  return Boolean(
    await pluginService
      .getCredential(ITCH_PLUGIN_ID, ITCH_CREDENTIAL_KEY)
      .catch(() => null)
  );
});

registerEvent("clearStoredItchApiKey", async (event) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  if (activeImport) throw new Error("An itch.io import is still running.");
  await clearStoredItchApiKey();
  await pluginService
    .deleteCredential(ITCH_PLUGIN_ID, ITCH_CREDENTIAL_KEY)
    .catch((error) => {
      if (!(error instanceof Error) || error.message !== "plugin/not-installed")
        throw error;
    });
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

  const ownership = await pluginService.getProviderShopOwnership("itch");
  if (ownership === "plugin-disabled")
    throw new Error("plugin/provider-disabled");

  const mode = await getItchMode();
  if (mode === "plugin") {
    try {
      const result = await pluginService.runProviderAction(
        ITCH_PLUGIN_ID,
        ITCH_PROVIDER_ID,
        "launch",
        normalized
      );
      if (result.kind === "launch" || result.kind === "external") return;
    } catch (error) {
      logger.warn("[itch] plugin could not open the game", error);
    }
  }

  await launchItchGame(normalized, { allowInstall: ownership === "native" });
});
