import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

import { restoreCustomSnapshot } from "./custom-restore.js";

let root: string;

before(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-custom-restore-"));
});

after(async () => {
  await fsp.rm(root, { recursive: true, force: true });
});

test("copies the recorded custom save subtree into the local path", async () => {
  const backupDirectory = path.join(root, "snapshot");
  const gameDirectory = path.join(
    backupDirectory,
    "hydra_custom_8d59446a-791b-465d-9830-08de782e06ae"
  );
  await fsp.mkdir(
    path.join(gameDirectory, "drive-0", "srv", "pc-a", "saves", "slot1"),
    { recursive: true }
  );
  await fsp.writeFile(
    path.join(
      gameDirectory,
      "drive-0",
      "srv",
      "pc-a",
      "saves",
      "slot1",
      "save.dat"
    ),
    "from-a"
  );
  const destination = path.join(root, "pc-b", "saves");

  await restoreCustomSnapshot({
    backupDirectory,
    sourceRoot: "/srv/pc-a/saves",
    destination,
  });

  assert.equal(
    await fsp.readFile(path.join(destination, "slot1", "save.dat"), "utf8"),
    "from-a"
  );
});

test("maps a Windows snapshot even when restoring on another platform", async () => {
  const backupDirectory = path.join(root, "windows-snapshot");
  const gameDirectory = path.join(backupDirectory, "hydra_custom_game");
  await fsp.mkdir(
    path.join(gameDirectory, "drive-C", "Users", "player", "Saves"),
    {
      recursive: true,
    }
  );
  await fsp.writeFile(
    path.join(gameDirectory, "drive-C", "Users", "player", "Saves", "slot.dat"),
    "windows-save"
  );
  const destination = path.join(root, "linux-profile", "saves");

  await restoreCustomSnapshot({
    backupDirectory,
    sourceRoot: "C:\\Users\\player\\Saves",
    destination,
  });

  assert.equal(
    await fsp.readFile(path.join(destination, "slot.dat"), "utf8"),
    "windows-save"
  );
});

test("refuses a source outside the recorded drive tree", async () => {
  const backupDirectory = path.join(root, "bad-snapshot");
  const gameDirectory = path.join(backupDirectory, "hydra_custom_game");
  await fsp.mkdir(path.join(gameDirectory, "drive-0", "srv"), {
    recursive: true,
  });
  await assert.rejects(
    restoreCustomSnapshot({
      backupDirectory,
      sourceRoot: "/../../etc",
      destination: path.join(root, "bad-destination"),
    }),
    /backup-source-missing/
  );
});
