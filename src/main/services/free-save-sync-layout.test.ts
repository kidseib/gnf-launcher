import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import {
  getFreeSaveSyncGameRoot,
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

test("accepts only canonical snapshot ids", () => {
  assert.equal(
    validateBackupId("2026-12-01T03-51-26-509Z"),
    "2026-12-01T03-51-26-509Z"
  );
  for (const invalid of ["../escape", "2026-12-01", "2026-12-01TnowZ"]) {
    assert.throws(() => validateBackupId(invalid), /invalid-backup/);
  }
});
