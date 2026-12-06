import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  parseSteamAppManifest,
  parseSteamLoginUsers,
  readSteamLocalLibrary,
  readSteamLocalSession,
} from "./steam-local-library.js";

const LINKED = "76561198234567890";
const OTHER = "76561198000000001";

const LOGIN_USERS = `"users"
{
\t"${OTHER}"
\t{
\t\t"AccountName"\t\t"someone"
\t}
\t"${LINKED}"
\t{
\t\t"AccountName"\t\t"me"
\t\t"MostRecent"\t\t"1"
\t}
}
`;

test("the account Steam opens with is the one marked MostRecent", () => {
  assert.deepEqual(parseSteamLoginUsers(LOGIN_USERS), [
    { steamId64: OTHER, mostRecent: false, allowAutoLogin: false },
    { steamId64: LINKED, mostRecent: true, allowAutoLogin: false },
  ]);
});

test("a local session reports whether it is the linked account", async () => {
  const session = await readSteamLocalSession({
    steamDir: "C:/Steam",
    linkedSteamId64: LINKED,
    readFile: async (file) => {
      assert.ok(file.endsWith(path.join("config", "loginusers.vdf")));
      return LOGIN_USERS;
    },
  });
  assert.deepEqual(session, {
    steamId64: LINKED,
    matchesLinked: true,
    accounts: [OTHER, LINKED],
  });

  const mismatch = await readSteamLocalSession({
    steamDir: "C:/Steam",
    linkedSteamId64: "76561198111111111",
    readFile: async () => LOGIN_USERS,
  });
  assert.equal(mismatch?.matchesLinked, false);
});

test("an older client without MostRecent falls back to Steam's order", async () => {
  const session = await readSteamLocalSession({
    steamDir: "C:/Steam",
    linkedSteamId64: null,
    readFile: async () =>
      `"users"\n{\n"${OTHER}"\n{\n"AccountName" "a"\n}\n}\n`,
  });
  assert.equal(session?.steamId64, OTHER);
  assert.equal(session?.matchesLinked, true);
});

test("a missing Steam folder is not an error", async () => {
  assert.equal(
    await readSteamLocalSession({
      steamDir: null,
      linkedSteamId64: LINKED,
      readFile: async () => LOGIN_USERS,
    }),
    null
  );
  assert.equal(
    await readSteamLocalSession({
      steamDir: "C:/Steam",
      linkedSteamId64: LINKED,
      readFile: async () => {
        throw new Error("ENOENT");
      },
    }),
    null
  );
});

const MANIFEST = (appid: string, name: string, state: number) => `"AppState"
{
\t"appid"\t\t"${appid}"
\t"name"\t\t"${name}"
\t"StateFlags"\t\t"${state}"
}
`;

test("only fully installed manifests count as owned local games", () => {
  assert.deepEqual(parseSteamAppManifest(MANIFEST("400", "Portal", 4)), {
    steamAppId: "400",
    name: "Portal",
  });
  // Uninstalled (2 + 4 cleared) and updating: not launchable, so not owned.
  assert.equal(parseSteamAppManifest(MANIFEST("401", "Gone", 2)), null);
  assert.equal(parseSteamAppManifest(MANIFEST("402", "Updating", 1026)), null);
  assert.equal(parseSteamAppManifest('"AppState"\n{\n"name" "x"\n}\n'), null);
});

test("manifest games are collected from every library folder once", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gnf-steam-local-"));
  const libraryA = path.join(root, "Steam");
  const libraryB = path.join(root, "Library");
  try {
    for (const library of [libraryA, libraryB]) {
      await fs.mkdir(path.join(library, "steamapps"), { recursive: true });
    }
    await fs.writeFile(
      path.join(libraryA, "steamapps", "appmanifest_400.acf"),
      MANIFEST("400", "Portal", 4)
    );
    await fs.writeFile(
      path.join(libraryB, "steamapps", "appmanifest_400.acf"),
      MANIFEST("400", "Portal", 4)
    );
    await fs.writeFile(
      path.join(libraryB, "steamapps", "appmanifest_620.acf"),
      MANIFEST("620", "Portal 2", 4)
    );
    await fs.writeFile(
      path.join(libraryB, "steamapps", "appmanifest_730.acf"),
      MANIFEST("730", "Counter-Strike 2", 2)
    );
    await fs.writeFile(
      path.join(libraryB, "steamapps", "libraryfolders.vdf"),
      '"libraryfolders" {}'
    );

    const games = await readSteamLocalLibrary({
      libraryFolders: [libraryA, libraryB, path.join(root, "missing")],
    });
    assert.deepEqual(games.map((game) => game.steamAppId).sort(), [
      "400",
      "620",
    ]);
    assert.equal(
      games.every((game) => game.playTimeInSeconds === 0),
      true
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
