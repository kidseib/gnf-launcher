import assert from "node:assert/strict";
import test from "node:test";

import {
  discoverFreeSaveSyncFolders,
  findFolderSuggestionProvider,
} from "./free-save-sync-folders.ts";

test("detects locally synchronized Windows cloud folders", () => {
  const existing = new Set([
    "C:\\Users\\player\\Google Drive",
    "C:\\Users\\player\\OneDrive",
    "C:\\Users\\player\\Dropbox",
  ]);

  const suggestions = discoverFreeSaveSyncFolders({
    platform: "win32",
    homeDir: "C:\\Users\\player",
    env: {
      GoogleDrive: "C:\\Users\\player\\Google Drive",
      OneDrive: "C:\\Users\\player\\OneDrive",
    },
    isDirectory: (candidate) => existing.has(candidate),
  });

  assert.deepEqual(
    suggestions.map(({ provider, label }) => ({ provider, label })),
    [
      { provider: "google-drive", label: "Google Drive" },
      { provider: "onedrive", label: "OneDrive" },
      { provider: "dropbox", label: "Dropbox" },
    ]
  );
});

test("detects macOS CloudStorage mounts without hardcoding an account name", () => {
  const directories = new Set([
    "/Users/player/Dropbox",
    "/Users/player/Library/CloudStorage/GoogleDrive-player@example.com",
    "/Users/player/Library/CloudStorage/OneDrive-Personal",
  ]);

  const suggestions = discoverFreeSaveSyncFolders({
    platform: "darwin",
    homeDir: "/Users/player",
    env: {},
    isDirectory: (candidate) => directories.has(candidate),
    readDir: () => [
      "GoogleDrive-player@example.com",
      "OneDrive-Personal",
      "Other",
    ],
  });

  assert.deepEqual(
    suggestions.map(({ id, provider }) => ({ id, provider })),
    [
      { id: "dropbox", provider: "dropbox" },
      {
        id: "google-drive-GoogleDrive-player@example.com",
        provider: "google-drive",
      },
      { id: "onedrive-OneDrive-Personal", provider: "onedrive" },
    ]
  );
});

test("detects rclone mount folders on Linux", () => {
  const directories = new Set(["/home/player/rclone", "/home/player/mnt"]);

  const suggestions = discoverFreeSaveSyncFolders({
    platform: "linux",
    homeDir: "/home/player",
    env: {},
    isDirectory: (candidate) => directories.has(candidate),
  });

  assert.deepEqual(
    suggestions.map(({ id, provider }) => ({ id, provider })),
    [
      { id: "rclone", provider: "rclone" },
      { id: "rclone-mnt", provider: "rclone" },
    ]
  );
});

test("reports the provider for the selected folder and its children", () => {
  const suggestion = {
    id: "onedrive",
    provider: "onedrive" as const,
    label: "OneDrive",
    path: "/home/player/OneDrive",
  };

  assert.equal(
    findFolderSuggestionProvider([suggestion], "/home/player/OneDrive"),
    "onedrive"
  );
  assert.equal(
    findFolderSuggestionProvider(
      [suggestion],
      "/home/player/OneDrive/Hydra Save Sync"
    ),
    "onedrive"
  );
  assert.equal(
    findFolderSuggestionProvider([suggestion], "/home/player/Other"),
    null
  );
});
