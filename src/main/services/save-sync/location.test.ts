import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { probeSaveSyncLocation } from "./location.ts";

test("trusts a folder only after a write, flush and read-back probe", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-location-"));
  try {
    const result = await probeSaveSyncLocation(root);
    assert.equal(result.ok, true);
    assert.equal(result.reason, "ok");
    assert.equal(result.folderPath, root);
    assert.equal(
      result.rootPath,
      path.join(root, "Hydra Save Sync"),
      "probe prepares the child snapshot root"
    );

    const entries = await fsp.readdir(result.rootPath ?? root);
    assert.deepEqual(entries, [], "probe file is removed after verification");
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("rejects a selected path that is not a directory", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-location-"));
  const file = path.join(root, "not-a-folder");
  await fsp.writeFile(file, "x");
  try {
    const result = await probeSaveSyncLocation(file);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "not-a-directory");
    assert.match(result.message, /not a folder/i);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("reports an unreachable folder instead of trusting it", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-location-"));
  const missing = path.join(root, "missing-drive");
  try {
    const result = await probeSaveSyncLocation(missing);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "not-found");
    assert.match(result.message, /does not exist|not reachable/i);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
