import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  SaveSyncConfigStore,
  SAVE_SYNC_PLUGIN_ID,
  saveSyncGameKey,
} from "./config.ts";

test("migrates legacy settings once without overwriting plugin values", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-config-"));
  try {
    const store = new SaveSyncConfigStore(base);
    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    await store.setGame("steam", "123", { enabled: false });

    await store.migrateLegacy({
      folderPath: "/legacy/sync",
      games: [
        {
          shop: "steam",
          objectId: "123",
          enabled: true,
          pullBeforeLaunch: true,
        },
        { shop: "epic", objectId: "456", enabled: true },
      ],
    });

    const config = await store.read();
    assert.equal(config.folderPath, "/legacy/sync");
    assert.equal(config.games[saveSyncGameKey("steam", "123")]?.enabled, false);
    assert.equal(config.games[saveSyncGameKey("epic", "456")]?.enabled, true);
    assert.deepEqual(config.games[saveSyncGameKey("epic", "456")]?.settings, {
      enabled: true,
    });
    assert.equal(
      config.games[saveSyncGameKey("steam", "123")]?.settings,
      undefined
    );
    assert.ok(config.legacyMigratedAt);

    await store.migrateLegacy({
      folderPath: "/different",
      games: [{ shop: "custom", objectId: "new", enabled: true }],
    });
    const again = await store.read();
    assert.equal(again.folderPath, "/legacy/sync");
    assert.equal(again.games[saveSyncGameKey("custom", "new")], undefined);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("retires the legacy path and never silently restores it", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-retire-"));
  try {
    const store = new SaveSyncConfigStore(base);
    assert.equal(await store.isLegacyRetired(), false);

    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    store.setRuntimeActive(SAVE_SYNC_PLUGIN_ID);
    assert.equal(store.isProviderActive(), true);
    assert.equal(await store.isLegacyRetired(), true);

    await store.deactivatePlugin();
    assert.equal(store.isProviderActive(), false);
    const config = await store.read();
    assert.equal(config.mode, "plugin");
    assert.equal(config.pluginId, null);
    assert.equal(await store.isLegacyRetired(), true);

    // Persisted across a fresh store instance.
    const reloaded = new SaveSyncConfigStore(base);
    assert.equal(await reloaded.isLegacyRetired(), true);
    assert.equal(reloaded.isProviderActive(), false);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("explicitly resumes the built-in manager after plugin retirement", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-resume-"));
  try {
    const store = new SaveSyncConfigStore(base);
    await store.setFolder("/cloud/saves");
    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    await store.setGame("steam", "620", { enabled: true });
    await store.deactivatePlugin();
    assert.equal(await store.isLegacyRetired(), true);

    await store.resumeBuiltIn();
    assert.equal(store.isProviderActive(), false);
    assert.equal(await store.isLegacyRetired(), false);
    const config = await store.read();
    assert.equal(config.mode, "legacy");
    assert.equal(config.pluginId, null);
    assert.equal(config.folderPath, "/cloud/saves");
    assert.equal(
      config.games[saveSyncGameKey("steam", "620")]?.enabled,
      true,
      "the explicit resume keeps the per-game choice"
    );
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("activation preserves an existing retirement timestamp", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-retire2-"));
  try {
    const store = new SaveSyncConfigStore(base);
    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    const first = await store.read();
    await store.deactivatePlugin();
    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    const second = await store.read();
    assert.equal(second.legacyRetiredAt, first.legacyRetiredAt);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("keeps provider settings across deactivation and reload", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-config-"));
  try {
    const store = new SaveSyncConfigStore(base);
    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    await store.setProviderSettings({ enabled: true, snapshotsToKeep: "50" });

    await store.deactivatePlugin();
    const reloaded = new SaveSyncConfigStore(base);
    assert.deepEqual(await reloaded.getProviderSettings(), {
      enabled: true,
      snapshotsToKeep: "50",
    });
    const config = await reloaded.read();
    assert.equal(config.mode, "plugin");
    assert.equal(config.legacyRetiredAt !== null, true);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("keeps one master switch and per-game remote failures", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-master-"));
  try {
    const store = new SaveSyncConfigStore(base);
    const initial = await store.read();
    assert.equal(initial.enabled, true, "existing installs stay enabled");

    await store.setMasterEnabled(false);
    await store.recordFailure("steam", "620", "save-sync/folder-not-writable");
    const reloaded = new SaveSyncConfigStore(base);
    const config = await reloaded.read();
    assert.equal(config.enabled, false);
    assert.equal(
      config.failures[saveSyncGameKey("steam", "620")]?.reason,
      "save-sync/folder-not-writable"
    );

    await reloaded.clearFailure("steam", "620");
    assert.deepEqual((await reloaded.read()).failures, {});
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});
