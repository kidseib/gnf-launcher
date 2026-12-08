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
import { createSaveSyncOwnership } from "./ownership.ts";

test("plugin -> built-in -> plugin keeps the latest folder and game choices", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-owner-"));
  try {
    const store = new SaveSyncConfigStore(base);
    const now = new Date().toISOString();
    await store.update({
      mode: "plugin",
      pluginId: SAVE_SYNC_PLUGIN_ID,
      legacyMigratedAt: now,
      legacyRetiredAt: now,
    });

    let legacyFolder: string | null = null;
    const gameRecords = new Map<
      string,
      {
        freeSaveSyncEnabled?: boolean;
        freeSaveSyncPullBeforeLaunch?: boolean;
      }
    >();
    let providerActive = false;
    const ownership = createSaveSyncOwnership({
      config: store,
      isProviderActive: () => providerActive,
      writeLegacyFolder: async (folderPath) => {
        legacyFolder = folderPath;
      },
      updateGameRecord: async (shop, objectId, patch) => {
        const key = saveSyncGameKey(shop, objectId);
        gameRecords.set(key, { ...gameRecords.get(key), ...patch });
      },
    });

    // Plugin mode writes its own config copy, and the game record in parallel.
    await ownership.selectFolder("/sync/plugin-old");
    await ownership.setGameEnabled("steam", "10", true);
    await ownership.setPullBeforeLaunch("steam", "10", true);
    await ownership.setGameEnabled("steam", "20", true);

    assert.equal((await store.read()).folderPath, "/sync/plugin-old");
    assert.equal(gameRecords.get("steam:10")?.freeSaveSyncEnabled, true);

    // Explicit recovery copies the plugin's latest values to the built-in side.
    assert.equal(await ownership.resumeBuiltIn(), true);
    assert.equal((await store.read()).mode, "legacy");
    assert.equal(legacyFolder, "/sync/plugin-old");
    assert.equal(gameRecords.get("steam:10")?.freeSaveSyncEnabled, true);
    assert.equal(
      gameRecords.get("steam:10")?.freeSaveSyncPullBeforeLaunch,
      true
    );
    assert.equal(gameRecords.get("steam:20")?.freeSaveSyncEnabled, true);

    // Built-in changes are written to both sides while it owns the feature.
    await ownership.selectFolder("/sync/built-in-new");
    await ownership.setGameEnabled("steam", "10", false);
    await ownership.setPullBeforeLaunch("steam", "20", true);
    await ownership.setGameEnabled("epic", "30", true);
    assert.equal(legacyFolder, "/sync/built-in-new");
    assert.equal(gameRecords.get("steam:10")?.freeSaveSyncEnabled, false);
    assert.equal(
      gameRecords.get("steam:10")?.freeSaveSyncPullBeforeLaunch,
      false
    );
    assert.equal(
      gameRecords.get("steam:20")?.freeSaveSyncPullBeforeLaunch,
      true
    );
    assert.equal(gameRecords.get("epic:30")?.freeSaveSyncEnabled, true);

    // Re-enabling the extension must not re-run migration with stale values.
    await store.migrateLegacy({
      folderPath: "/sync/stale-plugin",
      games: [{ shop: "steam", objectId: "10", enabled: true }],
    });
    providerActive = true;
    await store.activatePlugin(SAVE_SYNC_PLUGIN_ID);
    const afterPlugin = await store.read();

    assert.equal(afterPlugin.mode, "plugin");
    assert.equal(afterPlugin.folderPath, "/sync/built-in-new");
    assert.equal(
      afterPlugin.games[saveSyncGameKey("steam", "10")]?.enabled,
      false
    );
    assert.equal(
      afterPlugin.games[saveSyncGameKey("steam", "10")]?.pullBeforeLaunch,
      false
    );
    assert.equal(
      afterPlugin.games[saveSyncGameKey("steam", "20")]?.pullBeforeLaunch,
      true
    );
    assert.equal(
      afterPlugin.games[saveSyncGameKey("epic", "30")]?.enabled,
      true
    );
    assert.notEqual(afterPlugin.folderPath, "/sync/plugin-old");
    assert.notEqual(afterPlugin.folderPath, "/sync/stale-plugin");
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});
