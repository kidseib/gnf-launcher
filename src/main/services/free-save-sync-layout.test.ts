import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  getFreeSaveSyncGameRoot,
  getFreeSaveSyncLudusaviName,
  getFreeSaveSyncOverrideKey,
  isFreeSaveSyncFolderAvailable,
  prepareFreeSaveSyncFolder,
  resolveFreeSaveSyncLudusaviTarget,
  SAVE_SYNC_FOLDER_NAME,
  validateBackupId,
} from "./free-save-sync-layout.ts";

test("keeps game folders inside the selected save-sync root", () => {
  const root = path.resolve("/tmp", "Hydra Save Sync");
  for (const objectId of [
    "../../../etc",
    "..\\..\\Windows",
    "a/b",
    "game:with:colons",
    "%2e%2e",
  ]) {
    const gameRoot = getFreeSaveSyncGameRoot(root, "itch", objectId);
    assert.ok(
      gameRoot.startsWith(`${root}${path.sep}`),
      `${objectId} escaped the root: ${gameRoot}`
    );
    assert.equal(
      gameRoot.split(path.sep).length,
      root.split(path.sep).length + 2
    );
  }
});

test("accepts a filesystem root as the selected folder", () => {
  assert.equal(
    getFreeSaveSyncGameRoot("/", "itch", "game-1"),
    path.resolve("/", "itch", "game-1")
  );
});

test("rejects object ids that would collapse the game root", () => {
  const root = path.resolve("/tmp", "Hydra Save Sync");
  for (const objectId of ["", ".", ".."]) {
    assert.throws(
      () => getFreeSaveSyncGameRoot(root, "itch", objectId),
      /invalid-game/
    );
  }
});

test("creates the child folder for a fresh save-sync selection", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-save-sync-"));
  try {
    const folder = await prepareFreeSaveSyncFolder(root);

    assert.equal(folder, path.join(root, SAVE_SYNC_FOLDER_NAME));
    assert.equal((await fsp.stat(folder)).isDirectory(), true);
    assert.equal(await isFreeSaveSyncFolderAvailable(root), true);
    assert.equal(
      await isFreeSaveSyncFolderAvailable(path.join(root, "missing")),
      false
    );

    await fsp.rm(folder, { recursive: true });
    await fsp.writeFile(folder, "");
    assert.equal(await isFreeSaveSyncFolderAvailable(root), false);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("rejects a selected save-sync path that is not a directory", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-save-sync-"));
  const file = path.join(root, "not-a-directory");
  await fsp.writeFile(file, "");
  try {
    await assert.rejects(
      prepareFreeSaveSyncFolder(file),
      /save-sync\/not-a-directory/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("looks up catalogue games by store id and local games by title", () => {
  assert.equal(
    getFreeSaveSyncLudusaviName({
      shop: "steam",
      objectId: "730",
      title: "Counter-Strike 2",
    }),
    "730"
  );
  assert.equal(
    getFreeSaveSyncLudusaviName({
      shop: "epic",
      objectId: "abc",
      title: "Fortnite",
    }),
    "abc"
  );
  assert.equal(
    getFreeSaveSyncLudusaviName({
      shop: "custom",
      objectId: "3f1a-uuid",
      title: "  Pokémon Emerald  ",
    }),
    "Pokémon Emerald"
  );
  assert.equal(
    getFreeSaveSyncLudusaviName({
      shop: "launchbox",
      objectId: "external-id",
      title: "Chrono Trigger",
    }),
    "Chrono Trigger"
  );
  assert.equal(
    getFreeSaveSyncLudusaviName({
      shop: "custom",
      objectId: "fallback-id",
      title: "   ",
    }),
    "fallback-id"
  );
});

test("binds custom paths to a stable game identity", () => {
  const first = { shop: "custom" as const, objectId: "uuid-1", title: "Sonic" };
  const second = {
    shop: "custom" as const,
    objectId: "uuid-2",
    title: "Sonic",
  };

  assert.equal(getFreeSaveSyncOverrideKey(first), "hydra:custom:uuid-1");
  assert.notEqual(
    getFreeSaveSyncOverrideKey(first),
    getFreeSaveSyncOverrideKey(second)
  );
  assert.equal(
    resolveFreeSaveSyncLudusaviTarget(first, "C:\\saves\\sonic.srm"),
    "hydra:custom:uuid-1"
  );
  assert.equal(resolveFreeSaveSyncLudusaviTarget(first, null), "Sonic");
  assert.equal(
    resolveFreeSaveSyncLudusaviTarget(
      { shop: "steam", objectId: "730", title: "Counter-Strike 2" },
      null
    ),
    "730"
  );
});

test("accepts only canonical snapshot ids", () => {
  assert.equal(
    validateBackupId("2026-12-01T03-51-26-509Z"),
    "2026-12-01T03-51-26-509Z"
  );
  for (const invalid of ["../escape", "2026-12-01", "2026-12-01TnowZ"]) {
    assert.throws(() => validateBackupId(invalid), /invalid-backup/);
  }
});
