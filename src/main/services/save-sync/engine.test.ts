import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { folderSaveSyncBackend } from "./backend.ts";
import { createSaveSyncEngine, type SaveSyncTransfer } from "./engine.ts";
import { SnapshotStore } from "./snapshot-store.ts";

const listFiles = async (root: string, prefix = ""): Promise<string[]> => {
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const relative = prefix ? path.join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path.join(root, entry.name), relative)));
    } else if (entry.isFile()) {
      files.push(relative);
    }
  }
  return files.sort();
};

/** A real filesystem transfer; no Ludusavi, no mocks. */
const realTransfer = (saveDir: string): SaveSyncTransfer => ({
  async capture({ directory }) {
    const files = await listFiles(saveDir);
    let totalBytes = 0;
    for (const relative of files) {
      const source = path.join(saveDir, relative);
      const destination = path.join(directory, "files", relative);
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      await fsp.copyFile(source, destination);
      totalBytes += (await fsp.stat(source)).size;
    }
    return { fileCount: files.length, totalBytes };
  },
  async apply({ directory }) {
    const sourceRoot = path.join(directory, "files");
    const files = await listFiles(sourceRoot);
    await fsp.rm(saveDir, { recursive: true, force: true });
    for (const relative of files) {
      const destination = path.join(saveDir, relative);
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      await fsp.copyFile(path.join(sourceRoot, relative), destination);
    }
  },
  async preview() {
    const files = await listFiles(saveDir);
    return { files: files.map((relative) => path.join(saveDir, relative)) };
  },
});

const engineFor = (
  root: string,
  saveDir: string,
  identity: { machineId: string; hostname: string; now: Date }
) =>
  createSaveSyncEngine({
    store: new SnapshotStore(root),
    transfer: realTransfer(saveDir),
    hostname: identity.hostname,
    platform: "linux",
    machineId: async () => identity.machineId,
    now: () => identity.now,
  });

test("synchronizes real save files between two isolated profiles", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-profiles-"));
  try {
    const shared = path.join(base, "shared");
    await fsp.mkdir(shared, { recursive: true });
    const root = await folderSaveSyncBackend.prepare(shared);

    const saveA = path.join(base, "profile-a", "saves");
    const saveB = path.join(base, "profile-b", "saves");
    await fsp.mkdir(saveA, { recursive: true });
    await fsp.mkdir(saveB, { recursive: true });
    await fsp.writeFile(path.join(saveA, "slot1.sav"), "A-progress");
    await fsp.mkdir(path.join(saveA, "nested"), { recursive: true });
    await fsp.writeFile(path.join(saveA, "nested", "extra.sav"), "A-extra");
    await fsp.writeFile(path.join(saveB, "slot1.sav"), "B-progress");

    const engineA = engineFor(root, saveA, {
      machineId: "machine-a",
      hostname: "pc-a",
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    const engineB = engineFor(root, saveB, {
      machineId: "machine-b",
      hostname: "pc-b",
      now: new Date("2026-01-02T00:00:00.000Z"),
    });
    const identity = { shop: "custom" as const, objectId: "game-1" };

    const snapshot = await engineA.createSnapshot({
      ...identity,
      title: "Game One",
      target: "Game One",
      winePrefix: null,
      label: "Manual backup",
      isRunning: false,
    });
    assert.equal(snapshot.fileCount, 2);

    // Same machine never offers its own snapshot as a remote state.
    assert.equal(await engineA.findNewerRemote(identity, null), null);

    const remote = await engineB.findNewerRemote(identity, null);
    assert.equal(remote?.id, snapshot.id);

    await engineB.restoreSnapshot({
      ...identity,
      target: "Game One",
      winePrefix: null,
      backupId: snapshot.id,
      isRunning: false,
    });

    assert.equal(
      await fsp.readFile(path.join(saveB, "slot1.sav"), "utf8"),
      "A-progress"
    );
    assert.equal(
      await fsp.readFile(path.join(saveB, "nested", "extra.sav"), "utf8"),
      "A-extra"
    );

    // Restore kept B's previous state as a tagged safety snapshot.
    const backups = await engineB.listBackups(identity);
    assert.equal(backups.length, 2);
    const safety = backups.find((backup) => backup.safety);
    assert.ok(safety, "expected a before-restore safety snapshot");
    assert.equal(safety.label, "Before restore");
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("detects local save changes since the last snapshot", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-changes-"));
  try {
    const saveDir = path.join(base, "saves");
    await fsp.mkdir(saveDir, { recursive: true });
    await fsp.writeFile(path.join(saveDir, "slot1.sav"), "progress");
    const engine = engineFor(path.join(base, "root"), saveDir, {
      machineId: "machine-a",
      hostname: "pc-a",
      now: new Date("2026-01-01T00:00:00.000Z"),
    });

    const input = {
      shop: "custom" as const,
      target: "Game",
      winePrefix: null,
      lastBackupAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    assert.equal(
      await engine.hasLocalChangesSince({
        ...input,
        statMtimeMs: async () => new Date("2025-12-31T00:00:00.000Z").getTime(),
      }),
      false
    );
    assert.equal(
      await engine.hasLocalChangesSince({
        ...input,
        statMtimeMs: async () => new Date("2026-01-02T00:00:00.000Z").getTime(),
      }),
      true
    );
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("treats unsnapshotted local saves as a conflict", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-unsaved-"));
  try {
    const saveDir = path.join(base, "saves");
    await fsp.mkdir(saveDir, { recursive: true });
    const saveFile = path.join(saveDir, "slot1.sav");
    await fsp.writeFile(saveFile, "progress");
    const engine = engineFor(path.join(base, "root"), saveDir, {
      machineId: "machine-a",
      hostname: "pc-a",
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    const input = {
      shop: "custom" as const,
      target: "Game",
      winePrefix: null,
      lastBackupAt: null,
    };
    assert.equal(await engine.hasLocalChangesSince(input), true);

    await fsp.rm(saveFile);
    assert.equal(await engine.hasLocalChangesSince(input), false);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("fails closed when the local save state cannot be read", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-preview-"));
  try {
    const saveDir = path.join(base, "saves");
    await fsp.mkdir(saveDir, { recursive: true });
    const transfer = realTransfer(saveDir);
    transfer.preview = async () => null;
    const engine = createSaveSyncEngine({
      store: new SnapshotStore(path.join(base, "root")),
      transfer,
      hostname: "pc-a",
      platform: "linux",
      machineId: async () => "machine-a",
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });
    const input = {
      shop: "custom" as const,
      target: "Game",
      winePrefix: null,
    };

    // No prior snapshot is not proof that local saves are absent; the
    // pre-launch pull must not overwrite an unreadable local save state.
    assert.equal(
      await engine.hasLocalChangesSince({ ...input, lastBackupAt: null }),
      true
    );
    assert.equal(
      await engine.hasLocalChangesSince({
        ...input,
        lastBackupAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
      true
    );
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("refuses to snapshot or restore a running game", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-running-"));
  try {
    const saveDir = path.join(base, "saves");
    await fsp.mkdir(saveDir, { recursive: true });
    await fsp.writeFile(path.join(saveDir, "slot1.sav"), "progress");
    const engine = engineFor(path.join(base, "root"), saveDir, {
      machineId: "machine-a",
      hostname: "pc-a",
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    await assert.rejects(
      engine.createSnapshot({
        shop: "custom",
        objectId: "game-1",
        title: "Game",
        target: "Game",
        winePrefix: null,
        label: null,
        isRunning: true,
      }),
      /save-sync\/game-running/
    );
    await assert.rejects(
      engine.restoreSnapshot({
        shop: "custom",
        objectId: "game-1",
        target: "Game",
        winePrefix: null,
        backupId: "2026-01-01T00-00-00-000Z",
        isRunning: true,
      }),
      /save-sync\/game-running/
    );
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("publishes snapshots atomically, keeps the previous one and never overwrites", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-atomic-"));
  try {
    const saveDir = path.join(base, "saves");
    await fsp.mkdir(saveDir, { recursive: true });
    await fsp.writeFile(path.join(saveDir, "slot1.sav"), "first");
    const root = path.join(base, "root");
    const store = new SnapshotStore(root);
    const identity = { shop: "custom" as const, objectId: "game-1" };
    const transfer = realTransfer(saveDir);
    let now = new Date("2026-01-01T00:00:00.000Z");
    const engine = createSaveSyncEngine({
      store,
      transfer,
      hostname: "pc-a",
      platform: "linux",
      machineId: async () => "machine-a",
      now: () => now,
    });
    const input = {
      ...identity,
      title: "Game One",
      target: "Game One",
      winePrefix: null,
      label: "Manual backup",
      isRunning: false,
    };

    const first = await engine.createSnapshot(input);
    await fsp.writeFile(path.join(saveDir, "slot1.sav"), "second");
    now = new Date("2026-01-01T00:00:01.000Z");
    const second = await engine.createSnapshot(input);
    assert.notEqual(first.id, second.id);
    assert.equal((await engine.listBackups(identity)).length, 2);

    // Reusing a millisecond must not replace the already-published snapshot.
    await assert.rejects(
      engine.createSnapshot(input),
      /save-sync\/snapshot-exists/
    );
    assert.equal((await engine.listBackups(identity)).length, 2);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test("leaves no published snapshot or staging tree when a capture fails", async () => {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-sync-partial-"));
  try {
    const saveDir = path.join(base, "saves");
    await fsp.mkdir(saveDir, { recursive: true });
    await fsp.writeFile(path.join(saveDir, "slot1.sav"), "progress");
    const root = path.join(base, "root");
    const store = new SnapshotStore(root);
    const identity = { shop: "custom" as const, objectId: "game-1" };
    const working = realTransfer(saveDir);
    const failing: SaveSyncTransfer = {
      ...working,
      async capture({ directory }) {
        await fsp.writeFile(path.join(directory, "half.sav"), "partial");
        throw new Error("share went away");
      },
    };
    const engine = createSaveSyncEngine({
      store,
      transfer: failing,
      hostname: "pc-a",
      platform: "linux",
      machineId: async () => "machine-a",
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });

    await assert.rejects(
      engine.createSnapshot({
        ...identity,
        title: "Game One",
        target: "Game One",
        winePrefix: null,
        label: "Manual backup",
        isRunning: false,
      }),
      /share went away/
    );
    assert.deepEqual(await engine.listBackups(identity), []);

    const entries = await fsp
      .readdir(store.gameRoot(identity), { withFileTypes: true })
      .catch(() => []);
    assert.equal(
      entries.some((entry) => entry.name.startsWith(".staging-")),
      false,
      "staging directory is discarded after failure"
    );
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});
