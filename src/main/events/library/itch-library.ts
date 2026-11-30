import { dialog } from "electron";
import path from "node:path";
import { WindowManager, logger } from "@main/services";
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

registerEvent("importItchLibrary", async (event, key: unknown) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });

  const apiKey =
    typeof key === "string" && key.length <= 1024 ? key.trim() : "";

  if (!apiKey) throw new Error("Enter an itch.io API key and try again.");
  if (activeImport) throw new Error("An itch.io import is already running.");

  const selection = await dialog.showOpenDialog({
    title: "Select the official itch.io Butler executable",
    properties: ["openFile"],
  });

  if (selection.canceled) return null;

  const executable = selection.filePaths[0];

  if (!executable || !/^butler(?:\.exe)?$/i.test(path.basename(executable))) {
    throw new Error("Select butler or butler.exe from itch.io.");
  }

  const controller = new AbortController();
  activeImport = controller;

  try {
    // Idempotent, and it guarantees the import never writes a legacy key.
    await runItchLegacyMigration();

    const result = await importItchLibraryWithButler({
      apiKey,
      butlerExecutable: executable,
      signal: controller.signal,
      onProgress: (progress) =>
        WindowManager.sendToAppWindows("on-itch-import-progress", progress),
    });

    return {
      added: result.added,
      updated: result.updated,
      owned: result.owned,
      installed: result.installed,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      logger.info("[itch] import cancelled by the user");
      return null;
    }

    logger.error("[itch] import failed", error);
    throw new Error(
      "Could not import itch.io games. Check Butler, your API key, and your connection."
    );
  } finally {
    activeImport = null;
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

  await launchItchGame(normalized);
});
