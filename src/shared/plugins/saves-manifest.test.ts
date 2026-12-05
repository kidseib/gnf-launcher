import assert from "node:assert/strict";
import test from "node:test";

import { parsePluginManifest } from "./manifest.js";

const syncManifest = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id: "gg.gamesnotfound.sync",
  name: "GNF Sync",
  version: "1.0.0",
  sdkVersion: 4,
  entry: "index.js",
  permissions: ["saves:manage", "saves:hooks", "ui:settings-panel"],
  settings: [
    {
      key: "autoBackup",
      label: "Back up after playing",
      type: "boolean",
      default: true,
    },
  ],
  saveProvider: {
    id: "gg.gamesnotfound.sync.provider",
    name: "GNF Sync",
    backend: "folder",
    hooks: ["pre-launch-pull", "post-exit-backup"],
    perGameSettings: [
      {
        key: "conflictPolicy",
        label: "Conflict policy",
        type: "select",
        options: [
          { value: "ask", label: "Ask me" },
          { value: "pull", label: "Pull newer" },
        ],
        default: "ask",
      },
    ],
  },
  ...overrides,
});

test("accepts a complete SDK 4 save provider manifest", () => {
  const parsed = parsePluginManifest(syncManifest());
  assert.equal(parsed.sdkVersion, 4);
  assert.equal(parsed.saveProvider?.backend, "folder");
  assert.deepEqual(parsed.saveProvider?.hooks, [
    "pre-launch-pull",
    "post-exit-backup",
  ]);
  assert.equal(
    parsed.saveProvider?.perGameSettings?.[0]?.key,
    "conflictPolicy"
  );
});

test("rejects a save provider without saves:manage", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        syncManifest({
          permissions: ["saves:hooks", "ui:settings-panel"],
        })
      ),
    /save-provider-permission/
  );
});

test("rejects hooks without saves:hooks", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        syncManifest({ permissions: ["saves:manage", "ui:settings-panel"] })
      ),
    /save-provider-hooks-permission/
  );
});

test("rejects per-game settings without ui:settings-panel", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        syncManifest({ permissions: ["saves:manage", "saves:hooks"] })
      ),
    /save-provider-setting-permission/
  );
});

test("rejects a save provider below SDK 4", () => {
  assert.throws(
    () => parsePluginManifest(syncManifest({ sdkVersion: 3 })),
    /save-provider-sdk/
  );
});

test("rejects an unknown save backend", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        syncManifest({
          saveProvider: {
            id: "gg.gamesnotfound.sync.provider",
            name: "GNF Sync",
            backend: "webdav",
          },
        })
      ),
    /save-provider-backend/
  );
});

test("rejects duplicate hooks", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        syncManifest({
          saveProvider: {
            id: "gg.gamesnotfound.sync.provider",
            name: "GNF Sync",
            backend: "folder",
            hooks: ["post-exit-backup", "post-exit-backup"],
          },
        })
      ),
    /save-provider-hooks/
  );
});

test("rejects an unknown save provider field", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        syncManifest({
          saveProvider: {
            id: "gg.gamesnotfound.sync.provider",
            name: "GNF Sync",
            backend: "folder",
            rcloneRemote: "gdrive",
          },
        })
      ),
    /save-provider-field/
  );
});
