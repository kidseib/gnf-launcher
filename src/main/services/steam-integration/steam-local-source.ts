import fs from "node:fs/promises";
import path from "node:path";

import type { SteamLocalSession } from "./steam-local-library.js";

/**
 * Steam's own local state as the source for a library.
 *
 * The owned-games API needs a web session GNF captured itself, so someone who
 * is signed in to the Steam app but never signed in inside GNF could see
 * "sign in to Steam again" forever. Steam already knows who is signed in and
 * what is installed: `config/loginusers.vdf` records the account (and whether
 * Steam keeps it signed in), `libraryfolders.vdf` lists the library folders,
 * `steamapps/appmanifest_*.acf` lists installed and updating games, and
 * `userdata/<account>/config/localconfig.vdf` records playtime per app.
 *
 * Everything here is pure reading of those files, through injectable readers
 * so tests can run against a simulated Steam tree.
 */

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
      /** False when playtime was not readable for the signed-in account. */
      playtimeAvailable: boolean;
      games: LocalSteamGame[];
    };

export interface LocalSteamGame {
  steamAppId: string;
  name: string;
  /** StateFlags bit 4 ("fully installed") is set. */
  installed: boolean;
}

export type SteamFileReader = {
  readFile: (file: string, encoding: "utf8") => Promise<string>;
  readdir: (dir: string) => Promise<string[]>;
  isDirectory?: (dir: string) => Promise<boolean>;
};

const defaultReader: SteamFileReader = {
  readFile: (file, encoding) => fs.readFile(file, encoding),
  readdir: (dir) => fs.readdir(dir),
  isDirectory: (dir) =>
    fs
      .stat(dir)
      .then((stats) => stats.isDirectory())
      .catch(() => false),
};

const STEAM_ID_64_PATTERN = /^7656119\d{10}$/;

/**
 * `loginusers.vdf` blocks for every account Steam has used here. Steam marks
 * exactly one with `MostRecent "1"` and `AllowAutoLogin "1"`; the newest block
 * is listed first, which is the fallback for older clients that omit them.
 */
export const parseSteamLoginUsers = (
  content: string
): { steamId64: string; mostRecent: boolean; allowAutoLogin: boolean }[] => {
  const accounts: {
    steamId64: string;
    mostRecent: boolean;
    allowAutoLogin: boolean;
  }[] = [];

  let current: (typeof accounts)[number] | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;

    if (line === "{") continue;
    if (line === "}") {
      if (current) accounts.push(current);
      current = null;
      continue;
    }

    if (!line.startsWith('"')) continue;

    const pair = /^"([^"]+)"\s+"([^"]*)"\s*$/.exec(line);
    if (pair) {
      if (current) {
        if (pair[1] === "MostRecent") current.mostRecent = pair[2] === "1";
        if (pair[1] === "AllowAutoLogin") {
          current.allowAutoLogin = pair[2] === "1";
        }
      }
      continue;
    }

    // A quoted key on its own line opens a block; account blocks are keyed by
    // SteamID64.
    const blockKey = /^"([^"]+)"\s*$/.exec(line)?.[1];
    if (blockKey && STEAM_ID_64_PATTERN.test(blockKey)) {
      current = {
        steamId64: blockKey,
        mostRecent: false,
        allowAutoLogin: false,
      };
    }
  }

  return accounts;
};

/** Library folders from `libraryfolders.vdf` (`"path" "D:\\SteamLibrary"`). */
export const parseSteamLibraryFolders = (content: string, steamDir: string) => {
  const folders = new Set<string>([path.normalize(steamDir)]);

  for (const match of content.matchAll(/"path"\s+"([^"]+)"/gi)) {
    const value = match[1].replaceAll("\\\\", "\\").trim();
    if (value) folders.add(path.normalize(value));
  }

  return [...folders];
};

/**
 * Playtime per appid from `localconfig.vdf`. Steam records `"Playtime
 * "12345"` (minutes) beside each app; only apps that have been played carry
 * it, so a missing entry means zero rather than unknown.
 */
export const parseSteamLocalPlaytime = (
  content: string
): Map<string, { minutes: number; lastPlayedUnix: number | null }> => {
  const playtime = new Map<
    string,
    { minutes: number; lastPlayedUnix: number | null }
  >();

  const appsBlock = /"apps"\s*\{([\s\S]*)/i.exec(content)?.[1] ?? content;
  let currentAppId: string | null = null;

  for (const rawLine of appsBlock.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const appBlock = /^"(\d+)"\s*$/.exec(line);
    if (appBlock) {
      currentAppId = appBlock[1];
      if (!playtime.has(currentAppId)) {
        playtime.set(currentAppId, { minutes: 0, lastPlayedUnix: null });
      }
      continue;
    }

    if (!currentAppId) continue;

    const pair = /^"([^"]+)"\s+"([^"]*)"\s*$/.exec(line);
    if (!pair) continue;

    const entry = playtime.get(currentAppId);
    if (!entry) continue;

    if (pair[1] === "Playtime" && /^\d+$/.test(pair[2])) {
      entry.minutes = Number.parseInt(pair[2], 10);
    }
    if (pair[1] === "LastPlayed" && /^\d+$/.test(pair[2])) {
      const unix = Number.parseInt(pair[2], 10);
      entry.lastPlayedUnix = unix > 0 ? unix : null;
    }
  }

  return playtime;
};

/** Every app Steam has a manifest for, installed or not, keyed by appid. */
const readAppManifests = async ({
  libraryFolders,
  reader,
}: {
  libraryFolders: string[];
  reader: SteamFileReader;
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
        // Every manifest is a game this account has in its library, whether
        // it is fully installed, queued or updating. The launcher's own
        // "installed and launchable" check is deliberately not applied here.
        const appId = /"appid"\s+"(\d+)"/i.exec(content)?.[1];
        const name = /"name"\s+"([^"]*)"/i.exec(content)?.[1]?.trim() ?? "";
        if (!appId || !/^[1-9]\d{0,9}$/.test(appId) || games.has(appId)) {
          continue;
        }
        const stateFlags = /"StateFlags"\s+"(\d+)"/i.exec(content)?.[1];
        games.set(appId, {
          steamAppId: appId,
          name,
          installed:
            stateFlags === undefined ||
            (Number.parseInt(stateFlags, 10) & 4) !== 0,
        });
      } catch {
        // One unreadable manifest must not hide the rest of the library.
      }
    }
  }

  return games;
};

/**
 * Resolves who is signed in to Steam on this PC and what their local library
 * holds. Never throws: a missing or unreadable file is reported as one of the
 * outcome kinds so the card can say exactly what is wrong.
 */
export const readLocalSteamSource = async ({
  steamDir,
  linkedSteamId64,
  reader = defaultReader,
}: {
  steamDir: string | null;
  linkedSteamId64?: string | null;
  reader?: SteamFileReader;
}): Promise<LocalSteamOutcome> => {
  if (!steamDir) return { kind: "no-installation" };

  const loginUsersPath = path.join(steamDir, "config", "loginusers.vdf");
  let loginUsers: string;
  try {
    loginUsers = await reader.readFile(loginUsersPath, "utf8");
  } catch {
    loginUsers = "";
  }

  const accounts = parseSteamLoginUsers(loginUsers);
  const signedIn =
    accounts.find((account) => account.mostRecent && account.allowAutoLogin) ??
    accounts.find((account) => account.mostRecent) ??
    null;

  if (!signedIn) {
    return { kind: "signed-out", steamDir };
  }

  let libraryFolders = [path.normalize(steamDir)];
  try {
    const libraryContent = await reader.readFile(
      path.join(steamDir, "config", "libraryfolders.vdf"),
      "utf8"
    );
    libraryFolders = parseSteamLibraryFolders(libraryContent, steamDir);
  } catch {
    // The default library under the install folder is still usable.
  }

  let playtime = new Map<
    string,
    { minutes: number; lastPlayedUnix: number | null }
  >();
  let playtimeAvailable = false;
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
    playtimeAvailable = playtime.size > 0;
  } catch {
    playtimeAvailable = false;
  }

  const games = await readAppManifests({ libraryFolders, reader });

  return {
    kind: "signed-in",
    steamDir,
    session: {
      steamId64: signedIn.steamId64,
      matchesLinked: !linkedSteamId64 || linkedSteamId64 === signedIn.steamId64,
      accounts: accounts.map((account) => account.steamId64),
    },
    accounts: accounts.map((account) => account.steamId64),
    playtimeAvailable,
    games: [...games.values()],
  };
};

/** Converts local records into the sync's library shape. */
export const localGamesToSourceLibrary = ({
  games,
  playtime,
}: {
  games: LocalSteamGame[];
  playtime: Map<string, number>;
}) =>
  games.map((game) => {
    const minutes = playtime.get(game.steamAppId) ?? 0;
    return {
      steamAppId: game.steamAppId,
      name: game.name,
      playTimeInSeconds: minutes * 60,
      lastPlayedAt: null as string | null,
    };
  });

/** Playtime minutes per appid for the signed-in account, for the merge. */
export const readSteamLocalPlaytimeMinutes = async ({
  steamDir,
  steamId64,
  reader = defaultReader,
}: {
  steamDir: string;
  steamId64: string;
  reader?: SteamFileReader;
}): Promise<Map<string, number>> => {
  try {
    const parsed = parseSteamLocalPlaytime(
      await reader.readFile(
        path.join(steamDir, "userdata", steamId64, "config", "localconfig.vdf"),
        "utf8"
      )
    );
    return new Map(
      [...parsed.entries()].map(([appId, entry]) => [appId, entry.minutes])
    );
  } catch {
    return new Map();
  }
};
