import assert from "node:assert/strict";
import test from "node:test";

import {
  isSteamLocalToolApp,
  localGamesToSourceLibrary,
  parseSteamLibraryFolders,
  parseSteamLocalPlaytime,
  parseSteamLoginUsers,
  readLocalSteamSource,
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
		"apps"
		{
			"620"		"1"
		}
	}
}
`,
  configLibraryFolders,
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
    "C:/Steam/steamapps/appmanifest_228980.acf": `"AppState"
{
	"appid"		"228980"
	"name"		"Steamworks Common Redistributables"
	"StateFlags"		"4"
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
				"Music"
				{
					"620"
					{
						"Playtime"		"1"
					}
				}
				"friends"
				{
					"620"
					{
						"Playtime"		"9999"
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
  configLibraryFolders?: string;
  manifests?: Record<string, string>;
  localConfig?: string;
} = {}): SteamFileReader => {
  const files = new Map<string, string>([
    ["C:/Steam/config/loginusers.vdf", loginUsers],
    ["C:/Steam/steamapps/libraryfolders.vdf", libraryFolders],
    ...(configLibraryFolders
      ? ([["C:/Steam/config/libraryfolders.vdf", configLibraryFolders]] as [
          string,
          string,
        ][])
      : []),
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

test("the library uses every library folder and skips Steam's own tools", async () => {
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

test("local playtime becomes seconds and a last-played time", async () => {
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree(),
  });
  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;

  const library = localGamesToSourceLibrary({
    games: outcome.games,
    playtime: outcome.playtime,
  });

  const portal2 = library.find((game) => game.steamAppId === "620");
  assert.equal(portal2?.playTimeInSeconds, 935 * 60);
  assert.equal(
    portal2?.lastPlayedAt,
    new Date(1796000000 * 1000).toISOString()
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
  assert.equal(parsed[1].autoLogin, false);
});

test("a one-line file with the brace beside the key still parses", () => {
  const parsed = parseSteamLoginUsers(
    `"users" { "${ME}" { "mostrecent" "1" "RememberPassword" "1" } }`
  );
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].steamId64, ME);
  assert.equal(parsed[0].mostRecent, true);
});

test("history-only blocks without a timestamp stay signed out", () => {
  const parsed = parseSteamLoginUsers(`"users"
{
	"${ME}"
	{
		"AccountName"		"tester"
		"RememberPassword"		"0"
	}
}
`);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].autoLogin, false);
  assert.equal(parsed[0].timestamp, 0);
});

test("a current client with AutoLogin and a timestamp is signed in", async () => {
  // Current Steam clients omit MostRecent/AllowAutoLogin, use lower-case
  // keys, and keep only AutoLogin plus the login timestamp.
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: makeSteamTree({
      loginUsers: `"users"
{
	"${OTHER}"
	{
		"AccountName"		"old"
		"RememberPassword"		"1"
		"autologin"		"0"
		"timestamp"		"1700000000"
	}
	"${ME}"
	{
		"AccountName"		"tester"
		"RememberPassword"		"1"
		"AutoLogin"		"1"
		"timestamp"		"1796000000"
	}
}
`,
    }),
  });

  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;
  assert.equal(outcome.session.steamId64, ME);
});

test("the newest timestamp decides when no login flag is written", () => {
  const parsed = parseSteamLoginUsers(`"users"
{
	"${ME}"
	{
		"AccountName"		"tester"
		"Timestamp"		"1796000000"
	}
	"${OTHER}"
	{
		"AccountName"		"old"
		"timestamp"		"1700000000"
	}
}
`);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].timestamp, 1796000000);
  assert.equal(parsed[1].autoLogin, false);
});

test("both library folder formats are read, escaped separators included", () => {
  const current = parseSteamLibraryFolders(
    `"libraryfolders"
{
	"0" { "path"		"E:\\\\Steam\\\\Games" }
	"1" { "path"		"F:\\\\Steam" }
	"TimeNextStatsReport"		"1234567890"
}
`,
    "C:\\Steam"
  );
  assert.deepEqual(current.sort(), [
    "C:\\Steam",
    "E:\\Steam\\Games",
    "F:\\Steam",
  ]);

  const legacy = parseSteamLibraryFolders(
    `"LibraryFolders"
{
	"TimeNextStatsReport"		"1234567890"
	"ContentStatsID"		"-1234"
	"1"		"G:\\\\SteamLibrary"
	"2"		"H:\\\\Games"
}
`,
    "C:\\Steam"
  );
  assert.deepEqual(legacy.sort(), [
    "C:\\Steam",
    "G:\\SteamLibrary",
    "H:\\Games",
  ]);
});

test("playtime only reads the apps block, not later appid-keyed sections", () => {
  const playtime = parseSteamLocalPlaytime(`"UserLocalConfigStore"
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
						"Playtime2wks"		"0"
					}
				}
				"Music"
				{
					"620"
					{
						"Playtime"		"1"
					}
				}
				"friends"
				{
					"620"
					{
						"Playtime"		"9999"
					}
				}
			}
		}
	}
}
`);
  assert.deepEqual(playtime.get("620"), {
    minutes: 935,
    lastPlayedAt: new Date(1796000000 * 1000).toISOString(),
  });
  assert.deepEqual(playtime.get("400"), { minutes: 0, lastPlayedAt: null });
});

test("Steam's own tools are recognised by id and by name", () => {
  assert.equal(
    isSteamLocalToolApp({
      steamAppId: "228980",
      name: "Steamworks Common Redistributables",
    }),
    true
  );
  assert.equal(
    isSteamLocalToolApp({ steamAppId: "1628350", name: "Anything" }),
    true
  );
  assert.equal(
    isSteamLocalToolApp({ steamAppId: "1493710", name: "Proton Experimental" }),
    true
  );
  assert.equal(
    isSteamLocalToolApp({ steamAppId: "620", name: "Portal 2" }),
    false
  );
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

test("the config copy of libraryfolders.vdf is used when steamapps has none", async () => {
  const reader = makeSteamTree({
    configLibraryFolders: `"libraryfolders"
{
	"0" { "path" "C:\\\\Steam" }
	"1" { "path" "D:\\\\SteamLibrary" }
}
`,
  });
  const outcome = await readLocalSteamSource({
    steamDir: "C:\\Steam",
    reader: {
      readFile: async (file, encoding) => {
        if (
          file.replaceAll("\\", "/") === "C:/Steam/steamapps/libraryfolders.vdf"
        ) {
          throw new Error("ENOENT");
        }
        return reader.readFile(file, encoding);
      },
      readdir: reader.readdir,
    },
  });
  assert.equal(outcome.kind, "signed-in");
  if (outcome.kind !== "signed-in") return;
  assert.ok(
    outcome.games.some((game) => game.steamAppId === "400"),
    "the second library folder is still read"
  );
});
