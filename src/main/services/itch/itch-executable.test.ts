import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import {
  isLikelyItchExecutable,
  resolveItchExecutable,
  scoreItchCandidate,
  selectItchExecutable,
  type ItchDirectoryEntry,
  type ItchDirectoryReader,
} from "./itch-executable.js";

const readerFrom = (
  tree: Record<string, ItchDirectoryEntry[]>
): ItchDirectoryReader => ({
  readDir: async (directory) => {
    const entries = tree[directory];
    if (!entries) throw new Error(`ENOENT: ${directory}`);
    return entries;
  },
});

const file = (name: string): ItchDirectoryEntry => ({
  name,
  isDirectory: false,
});
const dir = (name: string): ItchDirectoryEntry => ({
  name,
  isDirectory: true,
});

test("rejects installers, crash handlers and redistributables", () => {
  for (const name of [
    "unins000.exe",
    "UnityCrashHandler64.exe",
    "vc_redist.x64.exe",
    "dxsetup.exe",
    "7z.exe",
    "createdump.exe",
    "MyGame Setup.exe".replace(" Setup", "Setup"),
  ]) {
    assert.equal(isLikelyItchExecutable(name, "win32"), false, name);
  }

  assert.equal(isLikelyItchExecutable("Overland.exe", "win32"), true);
  assert.equal(isLikelyItchExecutable("overland.x86_64", "linux"), true);
  assert.equal(isLikelyItchExecutable("run.sh", "linux"), true);
  assert.equal(isLikelyItchExecutable("readme.txt", "linux"), false);
});

test("a title match outranks tooling and unrelated binaries", () => {
  const candidates = [
    { name: "helper.exe", relativePath: "tools/helper.exe", depth: 1 },
    { name: "Overland.exe", relativePath: "Overland.exe", depth: 0 },
    { name: "aaa.exe", relativePath: "aaa.exe", depth: 0 },
  ];

  const selected = selectItchExecutable(candidates, "Overland", "win32");
  assert.equal(selected?.relativePath, "Overland.exe");
});

test("deeper paths lose to shallow ones when nothing else separates them", () => {
  const shallow = { name: "game.exe", relativePath: "game.exe", depth: 0 };
  const deep = { name: "game.exe", relativePath: "bin/game.exe", depth: 1 };

  assert.ok(
    scoreItchCandidate(shallow, "Untitled", "win32") >
      scoreItchCandidate(deep, "Untitled", "win32")
  );
});

test("selects nothing when the folder holds no launchable file", () => {
  const selected = selectItchExecutable(
    [
      { name: "unins000.exe", relativePath: "unins000.exe", depth: 0 },
      { name: "data.ogg", relativePath: "data.ogg", depth: 0 },
    ],
    "Overland",
    "win32"
  );

  assert.equal(selected, null);
});

test("resolves an executable inside the install folder", async () => {
  const installFolder = path.join("/games", "overland");
  const reader = readerFrom({
    [installFolder]: [file("unins000.exe"), file("Overland.exe"), dir("data")],
    [path.join(installFolder, "data")]: [file("Overland.exe")],
  });

  const resolved = await resolveItchExecutable({
    installFolder,
    gameTitle: "Overland",
    platform: "win32",
    reader,
  });

  assert.equal(resolved, path.join(installFolder, "Overland.exe"));
});

test("falls back to a subfolder and prefers a Linux binary", async () => {
  const installFolder = path.join("/games", "celeste");
  const reader = readerFrom({
    [installFolder]: [file("readme.txt"), dir("bin")],
    [path.join(installFolder, "bin")]: [
      file("Celeste.x86_64"),
      file("Celeste.bin"),
    ],
  });

  const resolved = await resolveItchExecutable({
    installFolder,
    gameTitle: "Celeste",
    platform: "linux",
    reader,
  });

  assert.equal(resolved, path.join(installFolder, "bin", "Celeste.x86_64"));
});

test("a missing install folder resolves to null instead of throwing", async () => {
  const resolved = await resolveItchExecutable({
    installFolder: path.join("/games", "gone"),
    gameTitle: "Gone",
    platform: "win32",
    reader: readerFrom({}),
  });

  assert.equal(resolved, null);
});
