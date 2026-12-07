import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

import type { FreeSaveSyncFolderSuggestion } from "@types";
import { discoverFreeSaveSyncFolders } from "../free-save-sync-folders.js";
import { folderSaveSyncBackend } from "./backend.js";
import type { SaveSyncLocationTest } from "../../../shared/plugins/save-sync-settings.js";

const probeName = () => `.gnf-save-sync-probe-${randomUUID()}.tmp`;

const providerFor = (selectedFolder: string): string | null => {
  const suggestions: FreeSaveSyncFolderSuggestion[] =
    discoverFreeSaveSyncFolders({
      platform: process.platform,
      homeDir: os.homedir(),
      env: process.env,
    });
  const resolved = path.resolve(selectedFolder);
  return (
    suggestions.find((suggestion) => {
      const relative = path.relative(suggestion.path, resolved);
      return (
        relative === "" ||
        (relative !== ".." &&
          !relative.startsWith(`..${path.sep}`) &&
          !path.isAbsolute(relative))
      );
    })?.provider ?? null
  );
};

/**
 * A chosen cloud/NAS folder is not trusted just because it exists. Write a
 * uniquely named probe inside the destination, flush it, read it back byte for
 * byte and remove it. A location that cannot complete that round trip is not
 * saved as the sync folder.
 */
export const probeSaveSyncLocation = async (
  rawFolderPath: string
): Promise<SaveSyncLocationTest> => {
  const folderPath = path.resolve(rawFolderPath);
  let rootPath: string | null = null;
  let probePath: string | null = null;
  const base = {
    folderPath,
    rootPath,
    provider: providerFor(folderPath),
  };

  try {
    const stats = await fsp.stat(folderPath).catch(() => null);
    if (!stats) {
      return {
        ...base,
        ok: false,
        reason: "not-found",
        message: "That folder does not exist or is not reachable.",
      };
    }
    if (!stats.isDirectory()) {
      return {
        ...base,
        ok: false,
        reason: "not-a-directory",
        message: "That location is not a folder.",
      };
    }

    rootPath = await folderSaveSyncBackend.prepare(folderPath);
    await fsp.mkdir(rootPath, { recursive: true });
    const writable = await fsp
      .access(rootPath, fs.constants.W_OK)
      .then(() => true)
      .catch(() => false);
    if (!writable) {
      return {
        ...base,
        rootPath,
        ok: false,
        reason: "not-writable",
        message: "That folder is reachable but cannot be written to.",
      };
    }

    const payload = `gnf-save-sync ${randomUUID()} ${Date.now()}\n`;
    probePath = path.join(rootPath, probeName());
    const handle = await fsp.open(probePath, "w", 0o600);
    try {
      await handle.writeFile(payload, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    const readBack = await fsp.readFile(probePath, "utf8");
    if (readBack !== payload) {
      return {
        ...base,
        rootPath,
        ok: false,
        reason: "read-back-failed",
        message:
          "The folder accepted a write but returned different bytes. Reconnect the drive or choose another folder.",
      };
    }

    return {
      ...base,
      rootPath,
      ok: true,
      reason: "ok",
      message: "The folder is reachable and its contents can be read back.",
    };
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as NodeJS.ErrnoException).code)
        : "";
    const reason =
      code === "EACCES" || code === "EPERM"
        ? "not-writable"
        : code === "ENOENT"
          ? "not-found"
          : code === "ENOTDIR"
            ? "not-a-directory"
            : "unknown";
    return {
      ...base,
      rootPath,
      ok: false,
      reason,
      message:
        reason === "not-writable"
          ? "That folder is reachable but cannot be written to."
          : reason === "not-found"
            ? "The folder disappeared while it was being checked. Reconnect it and try again."
            : "The folder could not be written and read back. Reconnect it, then try again.",
    };
  } finally {
    if (probePath) {
      await fsp.rm(probePath, { force: true }).catch(() => {});
    }
  }
};
