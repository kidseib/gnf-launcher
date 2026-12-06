import fs from "node:fs/promises";
import path from "node:path";

/**
 * Steam's own local state as the source for an account and its library.
 *
 * The owned-games API needs a web session GNF captured itself, so someone who
 * is signed in to the Steam app but never signed in inside GNF could see "sign
 * in to Steam again" forever. Steam already knows who is signed in and what is
 * installed:
 *
 * - `config/loginusers.vdf` records every account used on this PC. Older
 *   clients mark the active one with `MostRecent`/`AllowAutoLogin`; current
 *   ones write `AutoLogin` and a login `timestamp` instead (often with
 *   lower-case keys), so all of them are read.
 * - `steamapps/libraryfolders.vdf` (new clients also mirror
 *   `config/libraryfolders.vdf`) lists every library folder. The old format
 *   keys folders by number instead of `path`.
 * - `steamapps/appmanifest_<appid>.acf` lists installed, queued and updating
 *   games for every library.
 * - `userdata/<account>/config/localconfig.vdf` records minutes played and the
 *   last-played time for that account.
 *
 * Everything here reads files only: no network, no Steam process, no writes
 * into Steam's folders. Readers are injectable so tests can use a simulated
 * tree.
 */

export interface SteamLocalSession {
  steamId64: string;
  /** False when the account Steam is signed into is not the GNF-linked one. */
  matchesLinked: boolean;
  accounts: string[];
}

export interface LocalSteamPlaytime {
  minutes: number;
  lastPlayedAt: string | null;
}

export interface LocalSteamGame {
  steamAppId: string;
  name: string;
  /** StateFlags bit 4 ("fully installed") is set. */
  installed: boolean;
}

export type LocalSteamOutcome =
  /** No Steam install found on this PC. */
  | { kind: "no-installation" }
  /** Steam is installed but no account is recorded as signed in. */
  | { kind: "signed-out"; steamDir: string }
  | {
      kind: "signed-in";
      steamDir: string;
      session: SteamLocalSession;
      /** Accounts Steam has used on this PC, most recent first. */
      accounts: string[];
      playtimeAvailable: boolean;
      playtime: Map<string, LocalSteamPlaytime>;
      games: LocalSteamGame[];
    };

export type SteamFileReader = {
  readFile: (file: string, encoding: "utf8") => Promise<string>;
  readdir: (dir: string) => Promise<string[]>;
};

const defaultReader: SteamFileReader = {
  readFile: (file, encoding) => fs.readFile(file, encoding),
  readdir: (dir) => fs.readdir(dir),
};

const STEAM_ID_64_PATTERN = /^7656119\d{10}$/;

/**
 * Valve's key-values format: quoted keys and values, `{` opening a block and
 * `}` closing it. Everything outside quotes (whitespace, comments, brackets)
 * is irrelevant, so this returns quoted strings and braces in order and lets
 * the callers walk the structure.
 */
const readVdfTokens = (content: string): string[] => {
  const tokens: string[] = [];
  for (const match of content.matchAll(/"(?:\\.|[^"\\])*"|[{}]/g)) {
    tokens.push(match[0]);
  }
  return tokens;
};

const unquote = (token: string) =>
  token
    .slice(1, -1)
    .replaceAll("\\\\", "\\")
    .replaceAll('\\"', '"')
    .replaceAll("\\n", "\n")
    .replaceAll("\\t", "\t");

/** Every `"key" "value"` pair in the file, whatever its block depth. */
const readVdfPairs = (content: string): { key: string; value: string }[] => {
  const tokens = readVdfTokens(content);
  const pairs: { key: string; value: string }[] = [];

  for (let index = 0; index < tokens.length - 1; index += 1) {
    const keyToken = tokens[index];
    const valueToken = tokens[index + 1];
    if (!keyToken.startsWith('"') || !valueToken.startsWith('"')) continue;
    pairs.push({ key: unquote(keyToken), value: unquote(valueToken) });
    index += 1;
  }

  return pairs;
};

export interface SteamLoginUser {
  steamId64: string;
  /** Older clients: the account Steam last opened. */
  mostRecent: boolean;
  /** Older clients: the remembered sign-in. */
  allowAutoLogin: boolean;
  /** Current clients: the account Steam signs in automatically. */
  autoLogin: boolean;
  /** Login time in seconds, written by current clients. */
  timestamp: number;
}

/**
 * `loginusers.vdf` blocks for every account Steam has used here.
 *
 * The key names are compared in lower case because Valve's writers disagree:
 * some versions emit `MostRecent`, others `mostrecent`. Steam marks its
 * current account with `MostRecent "1"`, `AllowAutoLogin "1"` or the newer
 * `AutoLogin "1"`; `timestamp` (the last login) is the fallback, because
 * current clients stop writing the first two.
 *
 * The walk is token-based, not line-based: Valve's own writers put a block's
 * `{` on the same line as its key and can emit the whole file on one line, and
 * a line parser silently finds no accounts there.
 */
export const parseSteamLoginUsers = (content: string): SteamLoginUser[] => {
  const tokens = readVdfTokens(content);
  const accounts: SteamLoginUser[] = [];

  let current: SteamLoginUser | null = null;
  let accountDepth = -1;
  let depth = 0;

  const finish = () => {
    if (current) accounts.push(current);
    current = null;
    accountDepth = -1;
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token === "{") {
      depth += 1;
      continue;
    }
    if (token === "}") {
      depth -= 1;
      if (current && depth < accountDepth) finish();
      continue;
    }

    const key = unquote(token);
    const next = tokens[index + 1];

    if (next === "{") {
      // Account blocks are keyed by SteamID64 and never nest.
      if (!current && STEAM_ID_64_PATTERN.test(key)) {
        current = {
          steamId64: key,
          mostRecent: false,
          allowAutoLogin: false,
          autoLogin: false,
          timestamp: 0,
        };
        accountDepth = depth + 1;
      }
      continue;
    }

    if (!current || next === undefined || next === "}") continue;

    const value = unquote(next);
    index += 1;
    const field = key.toLowerCase();
    if (field === "mostrecent") current.mostRecent = value === "1";
    if (field === "allowautologin") current.allowAutoLogin = value === "1";
    if (field === "autologin") current.autoLogin = value === "1";
    if (field === "timestamp" && /^\d+$/.test(value)) {
      current.timestamp = Number.parseInt(value, 10);
    }
  }

  finish();
  return accounts;
};

/**
 * Library folders from either `libraryfolders.vdf` format:
 *
 *   "1" { "path" "D:\\SteamLibrary" }     (current clients)
 *   "1"     "D:\\SteamLibrary"            (older clients)
 *
 * Only absolute paths are kept; the same file carries timestamps and a content
 * id that must not become folders.
 */
export const parseSteamLibraryFolders = (content: string, steamDir: string) => {
  const folders = new Set<string>([path.normalize(steamDir)]);

  for (const { key, value } of readVdfPairs(content)) {
    if (key !== "path" && !/^\d+$/.test(key)) continue;
    // Steam paths are written by the platform that wrote the file, not by the
    // platform GNF happens to run on (a Windows library can be inspected from
    // a Linux build and vice versa). Check both flavours instead of only the
    // host's `path.isAbsolute`.
    if (!path.isAbsolute(value) && !path.win32.isAbsolute(value)) continue;
    folders.add(path.normalize(value));
  }

  return [...folders];
};

/**
 * Playtime per appid from `localconfig.vdf`.
 *
 * Only app blocks directly under `"apps"` count. `localconfig.vdf` also keys
 * other sections by appid (friends, music, broadcasting), and reading those
 * would overwrite a real playtime with whatever they happen to record, so the
 * walk tracks its path through the file instead of scanning every numeric key.
 */
export const parseSteamLocalPlaytime = (
  content: string
): Map<string, LocalSteamPlaytime> => {
  const playtime = new Map<string, LocalSteamPlaytime>();
  const tokens = readVdfTokens(content);
  const stack: string[] = [];
  let currentAppId: string | null = null;
  // Depth of `Steam > apps`, so the walk cannot wander into another section
  // that happens to be keyed by appid.
  let appsDepth: number | null = null;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token === "{") continue;
    if (token === "}") {
      const closed = stack.pop();
      if (closed !== undefined && closed === currentAppId) currentAppId = null;
      if (appsDepth !== null && stack.length < appsDepth) appsDepth = null;
      continue;
    }

    const key = unquote(token);
    const next = tokens[index + 1];

    if (next === "{") {
      const parent = stack[stack.length - 1];
      stack.push(key);

      if (key === "apps" && parent === "Steam") appsDepth = stack.length;

      if (
        appsDepth !== null &&
        stack.length === appsDepth + 1 &&
        /^\d+$/.test(key)
      ) {
        currentAppId = key;
        if (!playtime.has(key)) {
          playtime.set(key, { minutes: 0, lastPlayedAt: null });
        }
      }
      index += 1;
      continue;
    }

    if (next === undefined || next === "}" || stack.length === 0) continue;

    const value = unquote(next);
    index += 1;

    const entry = currentAppId ? playtime.get(currentAppId) : undefined;
    if (!entry) continue;

    if (key === "Playtime" && /^\d+$/.test(value)) {
      entry.minutes = Number.parseInt(value, 10);
    }
    if (key === "LastPlayed" && /^\d+$/.test(value)) {
      const unix = Number.parseInt(value, 10);
      entry.lastPlayedAt =
        unix > 0 ? new Date(unix * 1000).toISOString() : null;
    }
  }

  return playtime;
};

/**
 * App IDs Steam installs for its own machinery. The owned-games API never
 * returns them, so a local import must not either: they would show up as games
 * with no art, no store page and nothing to launch.
 */
export const STEAM_LOCAL_TOOL_APP_IDS = new Set([
  "228980", // Steamworks Common Redistributables
  "1070560", // Steam Linux Runtime 1.0 (scout)
  "1391110", // Steam Linux Runtime 2.0 (soldier)
  "1628350", // Steam Linux Runtime 3.0 (sniper)
  "1493710", // Proton Experimental
  "2348590", // Proton Hotfix
  "2180100", // Proton EasyAntiCheat Runtime
  "1826330", // Proton BattlEye Runtime
]);

const STEAM_LOCAL_TOOL_NAME =
  /^(Steamworks Common Redistributables|Steam Linux Runtime.*|Proton(\s.*)?)$/i;

export const isSteamLocalToolApp = (game: {
  steamAppId: string;
  name: string;
}) =>
  STEAM_LOCAL_TOOL_APP_IDS.has(game.steamAppId) ||
  STEAM_LOCAL_TOOL_NAME.test(game.name.trim());

/** Every app Steam has a manifest for, installed, queued or updating. */
const readAppManifests = async ({
  libraryFolders,
  reader,
  log,
}: {
  libraryFolders: string[];
  reader: SteamFileReader;
  log?: (message: string) => void;
}) => {
  const games = new Map<string, LocalSteamGame>();

  for (const folder of libraryFolders) {
    const appsDir = path.join(folder, "steamapps");
    let entries: string[];
    try {
      entries = await reader.readdir(appsDir);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!/^appmanifest_\d+\.acf$/i.test(entry)) continue;
      try {
        const content = await reader.readFile(
          path.join(appsDir, entry),
          "utf8"
        );
        const pairs = new Map(
          readVdfPairs(content).map((pair) => [pair.key, pair.value])
        );
        const appId = pairs.get("appid")?.trim() ?? "";
        if (!/^[1-9]\d{0,9}$/.test(appId) || games.has(appId)) continue;
        // A manifest with no name is not something to offer as a game.
        const name = pairs.get("name")?.trim() ?? "";
        if (!name) {
          log?.(`Skipping unnamed Steam manifest ${entry}`);
          continue;
        }
        const stateFlags = pairs.get("StateFlags");
        const game: LocalSteamGame = {
          steamAppId: appId,
          name,
          installed:
            stateFlags === undefined ||
            (Number.parseInt(stateFlags, 10) & 4) !== 0,
        };
        if (isSteamLocalToolApp(game)) continue;
        games.set(appId, game);
      } catch {
        // One unreadable manifest must not hide the rest of the library.
      }
    }
  }

  return games;
};

/** Both places Steam keeps the library list, newest first. */
const readLibraryFolderList = async ({
  steamDir,
  reader,
}: {
  steamDir: string;
  reader: SteamFileReader;
}) => {
  for (const relative of [
    ["steamapps", "libraryfolders.vdf"],
    ["config", "libraryfolders.vdf"],
  ]) {
    try {
      const content = await reader.readFile(
        path.join(steamDir, ...relative),
        "utf8"
      );
      const folders = parseSteamLibraryFolders(content, steamDir);
      if (folders.length > 1) return folders;
    } catch {
      // Try the next location.
    }
  }
  return [path.normalize(steamDir)];
};

/**
 * Resolves who Steam is signed in as on this PC and what their library holds.
 * Never throws: a missing or unreadable file is reported as one of the outcome
 * kinds so the caller can say exactly what is wrong.
 */
export const readLocalSteamSource = async ({
  steamDir,
  linkedSteamId64,
  reader = defaultReader,
  log,
}: {
  steamDir: string | null;
  linkedSteamId64?: string | null;
  reader?: SteamFileReader;
  log?: (message: string) => void;
}): Promise<LocalSteamOutcome> => {
  if (!steamDir) return { kind: "no-installation" };

  let loginUsers = "";
  try {
    loginUsers = await reader.readFile(
      path.join(steamDir, "config", "loginusers.vdf"),
      "utf8"
    );
  } catch {
    loginUsers = "";
  }

  const accounts = parseSteamLoginUsers(loginUsers);
  // Only an account Steam marked as its current sign-in counts. The file also
  // lists accounts used in the past, and treating any of those as signed in
  // would import a library for someone who is not logged in. Current clients
  // write neither flag but keep the newer login `timestamp`, so the most
  // recently used account is the fallback (the rule Lutris and DroidDeck use).
  const signedIn =
    accounts.find(
      (account) =>
        account.allowAutoLogin || account.mostRecent || account.autoLogin
    ) ??
    [...accounts]
      .filter((account) => account.timestamp > 0)
      .sort((left, right) => right.timestamp - left.timestamp)[0] ??
    null;

  if (!signedIn) {
    return { kind: "signed-out", steamDir };
  }

  const libraryFolders = await readLibraryFolderList({ steamDir, reader });

  let playtime = new Map<string, LocalSteamPlaytime>();
  try {
    playtime = parseSteamLocalPlaytime(
      await reader.readFile(
        path.join(
          steamDir,
          "userdata",
          signedIn.steamId64,
          "config",
          "localconfig.vdf"
        ),
        "utf8"
      )
    );
  } catch {
    playtime = new Map();
  }

  const games = await readAppManifests({ libraryFolders, reader, log });

  return {
    kind: "signed-in",
    steamDir,
    session: {
      steamId64: signedIn.steamId64,
      matchesLinked: !linkedSteamId64 || linkedSteamId64 === signedIn.steamId64,
      accounts: accounts.map((account) => account.steamId64),
    },
    accounts: accounts.map((account) => account.steamId64),
    playtimeAvailable: playtime.size > 0,
    playtime,
    games: [...games.values()],
  };
};

/** Converts local records into the sync's library shape. */
export const localGamesToSourceLibrary = ({
  games,
  playtime,
}: {
  games: LocalSteamGame[];
  playtime: Map<string, LocalSteamPlaytime>;
}) =>
  games.map((game) => {
    const entry = playtime.get(game.steamAppId);
    return {
      steamAppId: game.steamAppId,
      name: game.name,
      playTimeInSeconds: (entry?.minutes ?? 0) * 60,
      lastPlayedAt: entry?.lastPlayedAt ?? null,
    };
  });
