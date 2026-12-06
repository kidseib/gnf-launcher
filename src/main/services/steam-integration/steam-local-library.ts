import fs from "node:fs/promises";
import path from "node:path";

import type { SteamSourceLibraryGame } from "@types";

/**
 * Steam's owned-games API answers a private profile with an empty response, so
 * a signed-in user can be told "your profile is private" and get nothing even
 * though Steam itself knows exactly what their account owns. `loginusers.vdf`
 * in the Steam install folder records that SteamID64; the app manifests in its
 * libraries list the games installed for this account.
 *
 * Everything here is pure file reading: no network, no Steam process, no
 * writing into Steam's folders.
 */

const STEAM_ID_64_PATTERN = /^7656119\d{10}$/;
const APP_MANIFEST_PATTERN = /^appmanifest_(\d+)\.acf$/i;

export interface SteamLocalSession {
  steamId64: string;
  /** False when the account Steam is signed into is not the GNF-linked one. */
  matchesLinked: boolean;
  accounts: string[];
}

const readVdfValue = (content: string, key: string): string | null => {
  const match = content.match(new RegExp(`"${key}"\\s+"([^"]*)"`, "i"));
  return match?.[1]?.trim() || null;
};

const readVdfNumber = (content: string, key: string): number | null => {
  const raw = readVdfValue(content, key);
  return raw && /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null;
};

/**
 * Steam keeps one block per account it has signed in on this PC, ordered most
 * recent first. The newest block is the account Steam will open with, which is
 * the one the local library belongs to.
 */
export const parseSteamLoginUsers = (content: string) => {
  const accounts: { steamId64: string; mostRecent: boolean }[] = [];

  let current: { steamId64: string; mostRecent: boolean } | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;

    if (line === "{") continue;
    if (line === "}") {
      if (current) accounts.push(current);
      current = null;
      continue;
    }

    if (line.startsWith('"')) {
      const idMatch = /^"(\d{17})"\s*$/.exec(line);
      if (idMatch && !current) {
        current = { steamId64: idMatch[1], mostRecent: false };
        continue;
      }
      if (current) {
        const flags = readVdfValue(line, "MostRecent");
        if (flags === "1") current.mostRecent = true;
      }
    }
  }

  return accounts;
};

export const readSteamLocalSession = async ({
  steamDir,
  linkedSteamId64,
  readFile = fs.readFile,
}: {
  steamDir: string | null;
  linkedSteamId64: string | null;
  readFile?: (file: string, encoding: "utf8") => Promise<string>;
}): Promise<SteamLocalSession | null> => {
  if (!steamDir) return null;
  let content: string;
  try {
    content = await readFile(
      path.join(steamDir, "config", "loginusers.vdf"),
      "utf8"
    );
  } catch {
    return null;
  }

  const parsed = parseSteamLoginUsers(content);
  // MostRecent is only set on one block; fall back to Steam's order when an
  // older client leaves it out.
  const active =
    parsed.find((account) => account.mostRecent) ?? parsed[0] ?? null;
  if (!active) return null;

  const accounts = parsed.map((account) => account.steamId64);

  return {
    steamId64: active.steamId64,
    matchesLinked: !linkedSteamId64 || linkedSteamId64 === active.steamId64,
    accounts,
  };
};

/** Reads appid and name from one `appmanifest_<appid>.acf`. */
export const parseSteamAppManifest = (
  content: string
): { steamAppId: string; name: string } | null => {
  const state = readVdfNumber(content, "StateFlags");
  // StateFlags 4 is "fully installed"; anything else is missing, updating or
  // uninstalled, so it must not be offered as an owned, launchable game.
  if (state !== null && (state & 4) === 0 && state !== 0) return null;
  const steamAppId = readVdfValue(content, "appid");
  if (!steamAppId || !/^[1-9]\d{0,9}$/.test(steamAppId)) return null;
  const name = readVdfValue(content, "name") ?? "";
  return { steamAppId, name };
};

/**
 * Lists the games installed in the given libraries. Names are empty when the
 * manifest omits them, which the caller fills from the library it already has.
 */
export const readSteamLocalLibrary = async ({
  libraryFolders,
}: {
  libraryFolders: string[];
}): Promise<SteamSourceLibraryGame[]> => {
  const games = new Map<string, SteamSourceLibraryGame>();

  for (const folder of libraryFolders) {
    const appsDir = path.join(folder, "steamapps");
    let entries: string[];
    try {
      entries = await fs.readdir(appsDir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!APP_MANIFEST_PATTERN.test(entry)) continue;
      try {
        const manifest = parseSteamAppManifest(
          await fs.readFile(path.join(appsDir, entry), "utf8")
        );
        if (!manifest || games.has(manifest.steamAppId)) continue;
        games.set(manifest.steamAppId, {
          steamAppId: manifest.steamAppId,
          name: manifest.name,
          playTimeInSeconds: 0,
          lastPlayedAt: null,
        });
      } catch {
        // An unreadable manifest is skipped; it must not hide the others.
      }
    }
  }

  return [...games.values()];
};

export { STEAM_ID_64_PATTERN };
