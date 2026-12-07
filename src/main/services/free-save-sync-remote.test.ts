import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  findNewerRemoteBackup,
  getFreeSaveSyncMachineId,
  isSnapshotFromAnotherMachine,
} from "./free-save-sync-remote.ts";

test("protects another machine's snapshots from deletion", () => {
  assert.equal(
    isSnapshotFromAnotherMachine(
      { hostname: "laptop", machineId: "other-machine" },
      "desktop",
      "this-machine"
    ),
    true
  );
  assert.equal(
    isSnapshotFromAnotherMachine(
      { hostname: "desktop", machineId: "this-machine" },
      "desktop",
      "this-machine"
    ),
    false
  );
  assert.equal(
    isSnapshotFromAnotherMachine(
      { hostname: "laptop" },
      "desktop",
      "this-machine"
    ),
    true,
    "pre-machine-id snapshots fall back to hostname"
  );
});

const backup = (input: {
  id: string;
  createdAt: string;
  hostname: string;
  machineId?: string;
  safety?: boolean;
}) => ({
  ...input,
  label: "After playing",
  fileCount: 1,
  totalBytes: 10,
  platform: "linux",
});

test("offers only newer snapshots from another machine", () => {
  const backups = [
    backup({
      id: "new-remote",
      createdAt: "2026-12-02T12:00:00.000Z",
      hostname: "same-name",
      machineId: "other-machine",
    }),
    backup({
      id: "old-remote",
      createdAt: "2026-12-01T12:00:00.000Z",
      hostname: "same-name",
      machineId: "other-machine",
    }),
    backup({
      id: "local",
      createdAt: "2026-12-02T13:00:00.000Z",
      hostname: "desktop",
      machineId: "this-machine",
    }),
  ];

  assert.equal(
    findNewerRemoteBackup(
      backups,
      new Date("2026-12-02T11:00:00.000Z").getTime(),
      "same-name",
      "this-machine"
    )?.id,
    "new-remote"
  );
  assert.equal(
    findNewerRemoteBackup(
      backups,
      new Date("2026-12-02T12:30:00.000Z").getTime(),
      "same-name",
      "this-machine"
    ),
    null
  );
  assert.equal(
    findNewerRemoteBackup(backups, null, "same-name", "this-machine")?.id,
    "new-remote"
  );
});

test("never offers a safety snapshot as a newer remote state", () => {
  const backups = [
    backup({
      id: "safety",
      createdAt: "2026-12-02T13:00:00.000Z",
      hostname: "laptop",
      machineId: "other-machine",
      safety: true,
    }),
    backup({
      id: "normal",
      createdAt: "2026-12-02T12:00:00.000Z",
      hostname: "laptop",
      machineId: "other-machine",
    }),
  ];

  assert.equal(
    findNewerRemoteBackup(backups, null, "desktop", "this-machine")?.id,
    "normal"
  );
  assert.equal(
    findNewerRemoteBackup([backups[0]!], null, "desktop", "this-machine"),
    null
  );
});

test("falls back to hostname for snapshots made before machine ids", () => {
  const backups = [
    backup({
      id: "legacy-remote",
      createdAt: "2026-12-02T12:00:00.000Z",
      hostname: "laptop",
    }),
  ];

  assert.equal(
    findNewerRemoteBackup(backups, null, "desktop", "this-machine")?.id,
    "legacy-remote"
  );
  assert.equal(
    findNewerRemoteBackup(backups, null, "laptop", "this-machine"),
    null
  );
});

test("persists one machine id across reads", async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-machine-"));
  try {
    const first = await getFreeSaveSyncMachineId(directory);
    const second = await getFreeSaveSyncMachineId(directory);
    assert.match(first, /^[0-9a-f-]{36}$/);
    assert.equal(first, second);
    assert.equal(
      (
        await fsp.readFile(path.join(directory, "save-sync-machine-id"), "utf8")
      ).trim().length > 0,
      true
    );
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
});

test("repairs a corrupt machine id instead of failing permanently", async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-machine-"));
  try {
    await fsp.writeFile(path.join(directory, "save-sync-machine-id"), "bad");
    const repaired = await getFreeSaveSyncMachineId(directory);
    assert.match(repaired, /^[0-9a-f-]{36}$/);
    assert.equal(await getFreeSaveSyncMachineId(directory), repaired);
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
});
