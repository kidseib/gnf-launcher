import fs from "node:fs";
import path from "node:path";

import type {
  FreeSaveSyncFolderProvider,
  FreeSaveSyncFolderSuggestion,
} from "@types";

export type { FreeSaveSyncFolderProvider, FreeSaveSyncFolderSuggestion };

interface DiscoverOptions {
  platform: NodeJS.Platform;
  homeDir: string;
  env: NodeJS.ProcessEnv;
  isDirectory?: (candidate: string) => boolean;
  readDir?: (directory: string) => string[];
}

const existingDirectory = (candidate: string): boolean => {
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
};

const pushUnique = (
  suggestions: FreeSaveSyncFolderSuggestion[],
  candidate: FreeSaveSyncFolderSuggestion
) => {
  const key = (value: string) =>
    process.platform === "win32" ? value.toLowerCase() : value;
  if (suggestions.some((entry) => key(entry.path) === key(candidate.path))) {
    return;
  }
  suggestions.push(candidate);
};

/**
 * Finds folders that a desktop sync client has already created. Hydra never
 * signs in to a cloud provider and never needs a hosted service here: a user
 * who already syncs a Drive/OneDrive/Dropbox folder gets one-click setup.
 */
export const discoverFreeSaveSyncFolders = (
  options: DiscoverOptions
): FreeSaveSyncFolderSuggestion[] => {
  const isDirectory = options.isDirectory ?? existingDirectory;
  const pathTools = options.platform === "win32" ? path.win32 : path.posix;
  const join = (...parts: string[]) =>
    pathTools.normalize(pathTools.join(...parts));
  const readDir =
    options.readDir ??
    ((directory: string) => {
      try {
        return fs.readdirSync(directory);
      } catch {
        return [];
      }
    });
  const found: FreeSaveSyncFolderSuggestion[] = [];
  const add = (
    provider: FreeSaveSyncFolderProvider,
    label: string,
    candidate: string | undefined,
    id: string
  ) => {
    if (!candidate) return;
    const resolved = join(candidate);
    if (!isDirectory(resolved)) return;
    pushUnique(found, { id, provider, label, path: resolved });
  };

  if (options.platform === "win32") {
    add(
      "google-drive",
      "Google Drive",
      options.env.GoogleDrive ?? join(options.homeDir, "Google Drive"),
      "google-drive"
    );
    add(
      "onedrive",
      "OneDrive",
      options.env.OneDrive ?? options.env.OneDriveConsumer,
      "onedrive"
    );
    add(
      "onedrive",
      "OneDrive (work)",
      options.env.OneDriveCommercial,
      "onedrive-work"
    );
    add(
      "dropbox",
      "Dropbox",
      options.env.Dropbox ?? join(options.homeDir, "Dropbox"),
      "dropbox"
    );
    add(
      "icloud",
      "iCloud Drive",
      join(options.homeDir, "iCloudDrive"),
      "icloud"
    );
    add(
      "syncthing",
      "Syncthing folder",
      join(options.homeDir, "Sync"),
      "syncthing"
    );
    return found;
  }

  if (options.platform === "darwin") {
    add("dropbox", "Dropbox", join(options.homeDir, "Dropbox"), "dropbox");
    add(
      "icloud",
      "iCloud Drive",
      join(
        options.homeDir,
        "Library",
        "Mobile Documents",
        "com~apple~CloudDocs"
      ),
      "icloud"
    );
    const cloudStorage = join(options.homeDir, "Library", "CloudStorage");
    for (const entry of readDir(cloudStorage)) {
      if (entry.startsWith("GoogleDrive-")) {
        add(
          "google-drive",
          "Google Drive",
          join(cloudStorage, entry),
          `google-drive-${entry}`
        );
      } else if (entry.startsWith("OneDrive-")) {
        add(
          "onedrive",
          "OneDrive",
          join(cloudStorage, entry),
          `onedrive-${entry}`
        );
      }
    }
    add(
      "syncthing",
      "Syncthing folder",
      join(options.homeDir, "Sync"),
      "syncthing"
    );
    add("rclone", "Rclone mount", join(options.homeDir, "rclone"), "rclone");
    return found;
  }

  add(
    "google-drive",
    "Google Drive",
    join(options.homeDir, "Google Drive"),
    "google-drive"
  );
  add(
    "google-drive",
    "Google Drive (mounted)",
    join(options.homeDir, "gdrive"),
    "google-drive-mounted"
  );
  add(
    "onedrive",
    "OneDrive",
    options.env.OneDrive ?? join(options.homeDir, "OneDrive"),
    "onedrive"
  );
  add("dropbox", "Dropbox", join(options.homeDir, "Dropbox"), "dropbox");
  add(
    "syncthing",
    "Syncthing folder",
    join(options.homeDir, "Sync"),
    "syncthing"
  );
  add("rclone", "Rclone mount", join(options.homeDir, "rclone"), "rclone");
  add("rclone", "Rclone mount", join(options.homeDir, "mnt"), "rclone-mnt");
  return found;
};

export const findFolderSuggestionProvider = (
  suggestions: readonly FreeSaveSyncFolderSuggestion[],
  selectedFolder: string | null | undefined
): FreeSaveSyncFolderProvider | null => {
  if (!selectedFolder) return null;
  const resolved = path.resolve(selectedFolder);
  const match = suggestions.find((suggestion) => {
    const relative = path.relative(suggestion.path, resolved);
    return (
      relative === "" ||
      (relative !== ".." &&
        !relative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relative))
    );
  });
  return match?.provider ?? null;
};
