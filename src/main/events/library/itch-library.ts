import { WindowManager, logger } from "@main/services";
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
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

let activeImport: AbortController | null = null;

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
      const executable = await ensureButlerExecutable();
      await runItchLegacyMigration();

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
  return hasStoredItchApiKey();
});

registerEvent("clearStoredItchApiKey", async (event) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  await clearStoredItchApiKey();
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

  await launchItchGame(normalized);
});
