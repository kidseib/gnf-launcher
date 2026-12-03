import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  getRecompLauncherLibraryStatus,
  readRecompLauncherLibrary,
  toRecompLauncherProviderGames,
} from "./recomplauncher-library.ts";

test("reads installed RecompLauncher games from an XDG data directory", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-recomp-launcher-")
  );
  try {
    const gameDirectory = path.join(root, "Games", "zelda");
    await fsp.mkdir(gameDirectory, { recursive: true });
    await fsp.writeFile(path.join(gameDirectory, "zelda64recomp"), "bin");
    await fsp.mkdir(path.join(root, "com.recomplauncher.app"), {
      recursive: true,
    });
    await fsp.writeFile(
      path.join(root, "com.recomplauncher.app", "library.json"),
      JSON.stringify({
        installed: {
          zelda64recomp: {
            id: "zelda64recomp",
            name: "Zelda 64: Recompiled",
            path: gameDirectory,
            exe: "zelda64recomp",
            repo: "Zelda64Recomp/Zelda64Recomp",
          },
          missing: {
            id: "missing",
            name: "Missing game",
            path: path.join(root, "missing"),
            exe: "missing",
          },
        },
      })
    );

    const options = {
      platform: "linux" as const,
      homeDir: root,
      env: { XDG_DATA_HOME: root },
    };
    const { library, path: libraryPath } =
      await readRecompLauncherLibrary(options);
    assert.equal(
      libraryPath,
      path.join(root, "com.recomplauncher.app", "library.json")
    );
    assert.ok(library);

    const { games, skipped } = await toRecompLauncherProviderGames(library);
    const byId = new Map(games.map((game) => [game.objectId, game]));
    assert.equal(games.length, 1);
    assert.equal(skipped, 1);
    assert.equal(
      byId.get("recomplauncher-zelda64recomp")?.executablePath,
      path.join(gameDirectory, "zelda64recomp")
    );
    assert.equal(byId.get("recomplauncher-zelda64recomp")?.shop, "custom");

    const status = await getRecompLauncherLibraryStatus(options);
    assert.deepEqual(status, {
      found: true,
      path: libraryPath,
      gameCount: 1,
      skippedCount: 1,
      selectedPath: null,
    });
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("reads the official Flatpak data directory", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-recomp-launcher-flatpak-")
  );
  try {
    const libraryDirectory = path.join(
      root,
      ".var",
      "app",
      "com.recomplauncher.RecompLauncher",
      "data",
      "com.recomplauncher.app"
    );
    await fsp.mkdir(libraryDirectory, { recursive: true });
    await fsp.writeFile(
      path.join(libraryDirectory, "library.json"),
      JSON.stringify({ installed: {} })
    );

    const { path: libraryPath } = await readRecompLauncherLibrary({
      platform: "linux",
      homeDir: root,
      env: {},
    });
    assert.equal(libraryPath, path.join(libraryDirectory, "library.json"));
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("prefers RECOMPLAUNCHER_LIBRARY_PATH for portable installs", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-recomp-launcher-portable-")
  );
  try {
    const customData = path.join(root, "custom-data");
    await fsp.mkdir(path.join(customData, "com.recomplauncher.app"), {
      recursive: true,
    });
    await fsp.writeFile(
      path.join(customData, "com.recomplauncher.app", "library.json"),
      JSON.stringify({ installed: {} })
    );

    const { path: libraryPath } = await readRecompLauncherLibrary({
      platform: "linux",
      homeDir: root,
      env: { RECOMPLAUNCHER_LIBRARY_PATH: customData },
    });
    assert.equal(
      libraryPath,
      path.join(customData, "com.recomplauncher.app", "library.json")
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("uses an explicitly selected RecompLauncher data folder", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-recomp-launcher-selected-")
  );
  try {
    const selected = path.join(root, "portable-data");
    const gameDirectory = path.join(selected, "games", "zelda");
    await fsp.mkdir(gameDirectory, { recursive: true });
    await fsp.writeFile(path.join(gameDirectory, "zelda64recomp"), "bin");
    await fsp.writeFile(
      path.join(selected, "library.json"),
      JSON.stringify({
        installed: {
          zelda: {
            id: "zelda",
            name: "Zelda",
            path: gameDirectory,
            exe: "zelda64recomp",
          },
        },
      })
    );

    const status = await getRecompLauncherLibraryStatus({
      platform: "linux",
      homeDir: root,
      env: {},
      libraryPath: selected,
    });
    assert.equal(status.found, true);
    assert.equal(status.path, path.join(selected, "library.json"));
    assert.equal(status.selectedPath, selected);
    assert.equal(status.gameCount, 1);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("does not import an executable outside the game folder", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-recomp-launcher-")
  );
  try {
    const gameDirectory = path.join(root, "game");
    await fsp.mkdir(gameDirectory, { recursive: true });
    const outside = path.join(root, "outside");
    await fsp.writeFile(outside, "bin");

    const { games, skipped } = await toRecompLauncherProviderGames({
      installed: {
        unsafe: {
          id: "unsafe",
          name: "Unsafe",
          path: gameDirectory,
          exe: "../outside",
        },
      },
    });

    assert.equal(games.length, 0);
    assert.equal(skipped, 1);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
