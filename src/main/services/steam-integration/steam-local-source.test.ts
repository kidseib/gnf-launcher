import assert from "node:assert/strict";
import test from "node:test";

import {
  localGamesToSourceLibrary,
  parseSteamLibraryFolders,
  parseSteamLocalPlaytime,
  parseSteamLoginUsers,
  readLocalSteamSource,
  readSteamLocalPlaytimeMinutes,
  type SteamFileReader,
} from "./steam-local-source.js";

const ME = "76561198000000042";
const OTHER = "76561198000000007";

/**
 * A simulated Steam installation, not a live account. The layout and VDF
 * shapes are what a Windows Steam client writes, trimmed to the parts GNF
 * reads.
 */
const makeSteamTree = ({
  loginUsers = `"users"
{
	"${ME}"
	{
		"AccountName"		"tester"
		"PersonaName"		"tester"
		"RememberPassword"		"1"
		"MostRecent"		"1"
		"AllowAutoLogin"		"1"
	}
}
`,
  libraryFolders = `"libraryfolders"
{
	"0"
	{
		"path"		"C:\\\\Steam"
	}
	"1"
	{
		"path"		"D:\\\\SteamLibrary"
	}
}
`,
  manifests = {
    "C:/Steam/steamapps/appmanifest_620.acf": `"AppState"
{
	"appid"		"620"
	"name"		"Portal 2"
	"StateFlags"		"4"
}
`,
    "D:/SteamLibrary/steamapps/appmanifest_400.acf": `"AppState"
{
	"appid"		"400"
	"name"		"Portal"
	"StateFlags"		"4"
}
`,
    "C:/Steam/steamapps/appmanifest_999999.acf": `"AppState"
{
	"appid"		"999999"
	"name"		"Updating Thing"
	"StateFlags"		"2"
}
`,
  },
  localConfig = `"UserLocalConfigStore"
{
	"Software"
	{
		"Valve"
		{
			"Steam"
			{
				"apps"
				{
					"620"
					{
						"LastPlayed"		"1796000000"
						"Playtime"		"935"
					}
					"400"
					{
						"Playtime"		"12"
					}
				}
			}
		}
	}
}
`,
}: {
  loginUsers?: string;
  libraryFolders?: string;
  manifests?: Record<string, string>;
  localConfig?: string;
} = {}): SteamFileReader => {
  const files = new Map<string, string>([
    ["C:/Steam/config/loginusers.vdf", loginUsers],
    ["C:/Steam/config/libraryfolders.vdf", libraryFolders],
    [`C:/Steam/userdata/${ME}/config/localconfig.vdf`, localConfig],
    ...Object.entries(manifests),
  ]);

  const dirs: Record<string, string[]> = {
    "C:/Steam/steamapps": Object.keys(manifests)
      .filter((file) => file.startsWith("C:/Steam/steamapps/"))
      .map((file) => file.split("/").pop()!),
    "D:/SteamLibrary/steamapps": Object.keys(manifests)
      .filter((file) => file.startsWith("D:/SteamLibrary/steamapps/"))
      .map((file) => file.split("/").pop()!),
  };

  return {
    readFile: async (file) => {
      const content = files.get(file.replaceAll("\\", "/"));
      if (content === undefined) {
        const error = new Error(`ENOENT ${file}`) as Error & { code: string };
        error.code = "ENOENT";
        throw error;
      }
      return content;
    },
    readdir: async (dir) => {
      const entries = dirs[dir.replaceAll("\\", "/")];
      if (!entries) {
        const error = new Error(`ENOENT ${dir}`) as Error & { code: string };
        error.code = "ENOENT";
        throw error;
      }
      return entries;
    },
  };
};

test("a signed-in Steam account resolves the Steam ID without any GNF session", async () => {
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree(),
  });

  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;
  assert.equal(outcome.session.steamId64, ME);
  assert.equal(outcome.session.matchesLinked, true);
  assert.equal(outcome.playtimeAvailable, true);
});

test("the library uses every library folder and keeps an updating game", async () => {
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree(),
  });
  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;

  const ids = outcome.games.map((game) => game.steamAppId).sort();
  assert.deepEqual(ids, ["400", "620", "999999"]);
  assert.equal(
    outcome.games.find((game) => game.steamAppId === "620")?.name,
    "Portal 2"
  );
});

test("local playtime becomes seconds on the sync library", async () => {
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree(),
  });
  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;

  const minutes = await readSteamLocalPlaytimeMinutes({
    steamDir: "C:\\Steam",
    steamId64: ME,
    reader: makeSteamTree(),
  });
  const library = localGamesToSourceLibrary({
    games: outcome.games,
    playtime: minutes,
  });

  assert.equal(
    library.find((game) => game.steamAppId === "620")?.playTimeInSeconds,
    935 * 60
  );
  assert.equal(
    library.find((game) => game.steamAppId === "400")?.playTimeInSeconds,
    12 * 60
  );
  assert.equal(
    library.find((game) => game.steamAppId === "999999")?.playTimeInSeconds,
    0
  );
});

test("no Steam installation and nobody signed in are different outcomes", async () => {
  assert.deepEqual(
    await readLocalSteamSource({ steamDir: null, reader: makeSteamTree() }),
    { kind: "no-installation" }
  );

  const signedOut = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree({
      loginUsers: `"users"\n{\n\t"${OTHER}"\n\t{\n\t\t"AccountName"\t\t"someone"\n\t}\n}\n`,
    }),
  });
  assert.equal(signedOut.kind, "signed-out");

  const noFile = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: {
      readFile: async () => {
        throw new Error("ENOENT");
      },
      readdir: async () => [],
    },
  });
  assert.equal(noFile.kind, "signed-out");
});

test("an account Steam opens with that is not the linked one is flagged", async () => {
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    linkedSteamId64: "76561198111111111",
    reader: makeSteamTree(),
  });
  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;
  assert.equal(outcome.session.matchesLinked, false);
});

test("a kept sign-in wins even when an older block is listed first", () => {
  const parsed = parseSteamLoginUsers(`"users"
{
	"${OTHER}"
	{
		"MostRecent"		"1"
	}
	"${ME}"
	{
		"AllowAutoLogin"		"1"
	}
}
`);
  assert.deepEqual(
    parsed.map((account) => account.steamId64),
    [OTHER, ME]
  );
  assert.equal(parsed[1].allowAutoLogin, true);
});

test("library folders, including escaped separators, are all read", () => {
  const folders = parseSteamLibraryFolders(
    `"libraryfolders"
{
	"0" { "path"		"E:\\\\Steam\\\\Games" }
	"1" { "path"		"F:\\\\Steam" }
}
`,
    "C:\\Steam"
  );
  assert.deepEqual(folders.sort(), [
    "C:\\Steam",
    "E:\\Steam\\Games",
    "F:\\Steam",
  ]);
});

test("playtime is read per app, ignoring unrelated keys", () => {
  const playtime = parseSteamLocalPlaytime(`"UserLocalConfigStore"
{
	"apps"
	{
		"620"
		{
			"LastPlayed"		"1796000000"
			"Playtime"		"935"
		}
		"400"
		{
			"Playtime2wks"		"0"
		}
	}
	"friends"
	{
		"620" { "Playtime" "9999" }
	}
}
`);
  assert.deepEqual(playtime.get("620"), {
    minutes: 935,
    lastPlayedUnix: 1796000000,
  });
  assert.deepEqual(playtime.get("400"), { minutes: 0, lastPlayedUnix: null });
});

test("a repeated read of the same tree is identical, so a second sync cannot duplicate", async () => {
  const first = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree(),
  });
  const second = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree(),
  });

  assert.equal(first.kind, "signed-in");
  assert.equal(second.kind, "signed-in");
  if (first.kind !== "signed-in" || second.kind !== "signed-in") return;

  const ids = (outcome: typeof first) =>
    outcome.games.map((game) => game.steamAppId).sort();
  assert.deepEqual(ids(first), ids(second));
  assert.equal(new Set(ids(second)).size, ids(second).length);
});

test("an empty library is reported, not thrown", async () => {
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree({
      manifests: {},
      libraryFolders: `"libraryfolders"\n{\n\t"0" { "path" "C:\\\\Steam" }\n}\n`,
    }),
  });
  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;
  assert.deepEqual(outcome.games, []);
});
