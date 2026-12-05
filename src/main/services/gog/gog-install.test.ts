import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  gogInstallDestination,
  installGogGame,
  isGogInstallFolder,
  isGogManagedFolder,
  mergeGogLibrary,
  normalizeGogInstallRecords,
  uninstallGogGame,
  type GogInstallIo,
  type GogInstallRecords,
} from "./gog-install.js";

const INSTALLER_BYTES = "fixture-installer-payload";
const INSTALLER_SHA = createHash("sha256")
  .update(INSTALLER_BYTES)
  .digest("hex");

const tempDir = () => fsp.mkdtemp(path.join(os.tmpdir(), "gnf-gog-test-"));

test("installs are addressed inside the managed root only", () => {
  const root = path.join("C:", "profile", "gog", "installs");
  assert.equal(
    gogInstallDestination(root, "1443370743"),
    path.join(root, "1443370743")
  );
  assert.throws(() => gogInstallDestination(root, "../escape"), /failed/);
  assert.equal(isGogManagedFolder(root, path.join(root, "1443370743")), true);
  assert.equal(isGogManagedFolder(root, root), false, "the root is not a game");
  assert.equal(
    isGogInstallFolder(root, "1443370743", path.join(root, "1443370743")),
    true
  );
  assert.equal(
    isGogInstallFolder(root, "1443370743", path.join(root, "999")),
    false,
    "a record cannot own a sibling game's folder"
  );
  assert.equal(
    isGogManagedFolder(root, path.join(root, "..", "escape")),
    false
  );
  assert.equal(
    isGogManagedFolder(root, path.join("C:", "profile", "Downloads")),
    false
  );
});

const createIo = (options: { writes?: string } = {}): GogInstallIo => {
  const writes = options.writes ?? "fixture game build";
  return {
    download: async (_url, destination, onProgress) => {
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      await fsp.writeFile(destination, INSTALLER_BYTES);
      onProgress(INSTALLER_BYTES.length, INSTALLER_BYTES.length);
    },
    sha256: async (filePath) =>
      createHash("sha256")
        .update(await fsp.readFile(filePath))
        .digest("hex"),
    size: async (filePath) => (await fsp.stat(filePath)).size,
    extract: async (_archive, outputDir, onProgress) => {
      await fsp.mkdir(outputDir, { recursive: true });
      await fsp.writeFile(path.join(outputDir, "FixtureGame.exe"), writes);
      await fsp.mkdir(path.join(outputDir, "data"), { recursive: true });
      await fsp.writeFile(path.join(outputDir, "data", "game.pak"), "assets");
      onProgress(1);
    },
    remove: async (target) => {
      await fsp.rm(target, { recursive: true, force: true });
    },
    rename: async (from, to) => {
      await fsp.rename(from, to);
    },
    exists: async (target) =>
      fsp
        .access(target)
        .then(() => true)
        .catch(() => false),
    findExecutable: async (directory) => {
      const entries = await fsp.readdir(directory, { recursive: true });
      const executable = entries.find((entry) => entry.endsWith(".exe"));
      return executable ? path.join(directory, executable) : null;
    },
  };
};

const plan = (
  overrides: Partial<Parameters<typeof installGogGame>[0]["plan"]> = {}
) => ({
  objectId: "1443370743",
  title: "Fixture Game",
  fileName: "installer.exe",
  sizeBytes: INSTALLER_BYTES.length,
  version: "1.2.0.4",
  sha256: INSTALLER_SHA,
  downloadUrl: "https://cdn.example/signed/installer.exe",
  ...overrides,
});

test("an install writes a runnable folder, a record and no scratch files", async () => {
  const root = await tempDir();
  const destination = path.join(root, "Fixture Game");
  const workDir = path.join(root, "work");
  const records: GogInstallRecords = {};
  const phases: string[] = [];

  const record = await installGogGame({
    plan: plan(),
    destination,
    workDir,
    records,
    io: createIo(),
    onProgress: (progress) => phases.push(progress.phase),
  });

  assert.equal(record.installFolder, destination);
  assert.equal(record.version, "1.2.0.4");
  assert.equal(
    record.executablePath,
    path.join(destination, "FixtureGame.exe")
  );
  assert.equal(record.sizeBytes, INSTALLER_BYTES.length);
  assert.deepEqual((await fsp.readdir(destination)).sort(), [
    "FixtureGame.exe",
    "data",
  ]);
  assert.deepEqual(
    [...new Set(phases)],
    ["downloading", "verifying", "extracting", "installing"],
    "every phase is reported"
  );
  assert.deepEqual(await fsp.readdir(workDir), [], "the download is removed");
  assert.equal(records["1443370743"]?.version, "1.2.0.4");
  await fsp.rm(root, { recursive: true, force: true });
});

test("a missing checksum refuses the install before anything is written", async () => {
  const root = await tempDir();
  const destination = path.join(root, "Fixture Game");
  const records: GogInstallRecords = {};

  await assert.rejects(
    installGogGame({
      plan: plan({ sha256: null }),
      destination,
      workDir: path.join(root, "work"),
      records,
      io: createIo(),
    }),
    /published no checksum/
  );
  assert.equal(
    await fsp.access(destination).then(
      () => true,
      () => false
    ),
    false
  );
  assert.deepEqual(records, {});
  await fsp.rm(root, { recursive: true, force: true });
});

test("a checksum mismatch leaves no partial install and no staging folder", async () => {
  const root = await tempDir();
  const destination = path.join(root, "Fixture Game");
  const records: GogInstallRecords = {};

  await assert.rejects(
    installGogGame({
      plan: plan({ sha256: "0".repeat(64) }),
      destination,
      workDir: path.join(root, "work"),
      records,
      io: createIo(),
    }),
    /did not match GOG's checksum/
  );
  assert.equal(
    await fsp.access(destination).then(
      () => true,
      () => false
    ),
    false
  );
  assert.equal(
    await fsp.access(`${destination}.gnf-staging`).then(
      () => true,
      () => false
    ),
    false
  );
  assert.deepEqual(records, {});
  await fsp.rm(root, { recursive: true, force: true });
});

test("an update replaces the build and advances the recorded version", async () => {
  const root = await tempDir();
  const destination = path.join(root, "Fixture Game");
  const workDir = path.join(root, "work");
  const records: GogInstallRecords = {};

  await installGogGame({
    plan: plan(),
    destination,
    workDir,
    records,
    io: createIo(),
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  });
  await fsp.writeFile(path.join(destination, "old-build.txt"), "old");

  const updated = await installGogGame({
    plan: plan({ version: "1.3.0.1" }),
    destination,
    workDir,
    records,
    io: createIo({ writes: "new fixture game build" }),
    replace: true,
    now: () => new Date("2026-02-01T00:00:00.000Z"),
  });

  assert.equal(updated.version, "1.3.0.1");
  assert.equal(updated.installedAt, "2026-02-01T00:00:00.000Z");
  assert.equal(
    await fsp.access(path.join(destination, "old-build.txt")).then(
      () => true,
      () => false
    ),
    false,
    "the previous build is gone"
  );
  assert.equal(
    await fsp.readFile(path.join(destination, "FixtureGame.exe"), "utf8"),
    "new fixture game build"
  );
  assert.equal(
    await fsp.access(`${destination}.gnf-previous`).then(
      () => true,
      () => false
    ),
    false
  );
  await fsp.rm(root, { recursive: true, force: true });
});

test("a failed update keeps the previous install byte-identical", async () => {
  const root = await tempDir();
  const destination = path.join(root, "Fixture Game");
  const workDir = path.join(root, "work");
  const records: GogInstallRecords = {};

  await installGogGame({
    plan: plan(),
    destination,
    workDir,
    records,
    io: createIo(),
  });
  const before = await fsp.readFile(path.join(destination, "FixtureGame.exe"));

  await assert.rejects(
    installGogGame({
      plan: plan({ version: "1.3.0.1", sha256: "1".repeat(64) }),
      destination,
      workDir,
      records,
      io: createIo({ writes: "replacement" }),
      replace: true,
    }),
    /did not match GOG's checksum/
  );

  assert.deepEqual(
    await fsp.readFile(path.join(destination, "FixtureGame.exe")),
    before
  );
  assert.equal(records["1443370743"]?.version, "1.2.0.4");
  await fsp.rm(root, { recursive: true, force: true });
});

test("an install without a game executable is refused", async () => {
  const root = await tempDir();
  const io = createIo();
  io.extract = async (_archive, outputDir) => {
    await fsp.mkdir(outputDir, { recursive: true });
    await fsp.writeFile(path.join(outputDir, "readme.txt"), "no exe");
  };
  await assert.rejects(
    installGogGame({
      plan: plan(),
      destination: path.join(root, "Fixture Game"),
      workDir: path.join(root, "work"),
      records: {},
      io,
    }),
    /found no game executable/
  );
  await fsp.rm(root, { recursive: true, force: true });
});

test("uninstall removes only the game it owns", async () => {
  const root = await tempDir();
  const io = createIo();
  const first = path.join(root, "First Game");
  const second = path.join(root, "Second Game");
  const records: GogInstallRecords = {};

  await installGogGame({
    plan: plan(),
    destination: first,
    workDir: path.join(root, "work"),
    records,
    io,
  });
  await installGogGame({
    plan: plan({ objectId: "9", title: "Second Game" }),
    destination: second,
    workDir: path.join(root, "work"),
    records,
    io,
  });

  assert.equal(
    await uninstallGogGame({ objectId: "1443370743", records, io }),
    true
  );
  assert.equal(
    await fsp.access(first).then(
      () => true,
      () => false
    ),
    false
  );
  assert.equal(
    await fsp.access(second).then(
      () => true,
      () => false
    ),
    true
  );
  assert.equal(records["1443370743"], undefined);
  assert.equal(records["9"]?.title, "Second Game");
  assert.equal(
    await uninstallGogGame({ objectId: "404", records, io }),
    false,
    "an unknown game is not an error"
  );
  await fsp.rm(root, { recursive: true, force: true });
});

test("installing an already installed game needs an explicit replace", async () => {
  const root = await tempDir();
  const destination = path.join(root, "Fixture Game");
  const records: GogInstallRecords = {};
  await installGogGame({
    plan: plan(),
    destination,
    workDir: path.join(root, "work"),
    records,
    io: createIo(),
  });

  await assert.rejects(
    installGogGame({
      plan: plan(),
      destination,
      workDir: path.join(root, "work"),
      records,
      io: createIo(),
    }),
    /already installed/
  );
  assert.equal(
    await fsp.access(destination).then(
      () => true,
      () => false
    ),
    true
  );
  await fsp.rm(root, { recursive: true, force: true });
});

test("the library merges owned games with install state", () => {
  const library = mergeGogLibrary({
    owned: [
      { objectId: "1", title: "Fresh" },
      { objectId: "2", title: "Installed" },
      { objectId: "3", title: "Stale" },
    ],
    records: {
      "2": {
        objectId: "2",
        title: "Installed",
        version: "1.0",
        installFolder: "D:/GOG/Installed",
        executablePath: "D:/GOG/Installed/game.exe",
        sizeBytes: 10,
        installedAt: "2026-01-01T00:00:00.000Z",
      },
      "3": {
        objectId: "3",
        title: "Stale",
        version: "1.0",
        installFolder: "D:/GOG/Stale",
        executablePath: "D:/GOG/Stale/game.exe",
        sizeBytes: 10,
        installedAt: "2026-01-01T00:00:00.000Z",
      },
    },
    latestVersions: { "3": "2.0" },
  });

  assert.deepEqual(
    library.map((game) => [game.objectId, game.state]),
    [
      ["1", "not-installed"],
      ["2", "installed"],
      ["3", "update-available"],
    ]
  );
});

test("stored records are validated instead of trusted", () => {
  assert.deepEqual(
    normalizeGogInstallRecords({
      "1443370743": {
        title: "Fixture Game",
        version: "1.0",
        installFolder: "D:/GOG/Fixture Game",
        executablePath: "D:/GOG/Fixture Game/game.exe",
        installedAt: "2026-01-01T00:00:00.000Z",
      },
      "../escape": { title: "bad", installFolder: "C:/", installedAt: "" },
      abc: { title: "bad" },
    }),
    {
      "1443370743": {
        objectId: "1443370743",
        title: "Fixture Game",
        version: "1.0",
        installFolder: "D:/GOG/Fixture Game",
        executablePath: "D:/GOG/Fixture Game/game.exe",
        sizeBytes: null,
        installedAt: "2026-01-01T00:00:00.000Z",
      },
    }
  );
});
