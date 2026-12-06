import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type {
  RecompLauncherImportResult,
  RecompLauncherLibraryStatus,
} from "@types";
import type { ProviderGame } from "../providers/provider-contract.js";
import type { RecompCatalogueEntry } from "./recomplauncher-catalogue.js";

const APP_ID = "com.recomplauncher.app";
const FLATPAK_APP_ID = "com.recomplauncher.RecompLauncher";

interface RecompLauncherInstalledGame {
  id: string;
  name: string;
  path: string;
  exe?: string | null;
}

interface RecompLauncherLibrary {
  installed: Record<string, RecompLauncherInstalledGame>;
}

export interface RecompLauncherDiscoveryOptions {
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  /** A data folder, or a library.json selected by the player. */
  libraryPath?: string | null;
}

const existingDirectory = async (candidate: string) => {
  try {
    return (await fsp.stat(candidate)).isDirectory();
  } catch {
    return false;
  }
};

/**
 * RecompLauncher keeps library.json in its Tauri application-data folder. The
 * Flatpak app id differs from that Tauri identifier, and its sandbox maps XDG
 * data to `~/.var/app/<flatpak-id>/data`. `RECOMPLAUNCHER_LIBRARY_PATH` covers
 * portable builds and custom data folders.
 */
export const getRecompLauncherLibraryCandidates = (
  options: RecompLauncherDiscoveryOptions = {}
): string[] => {
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const env = options.env ?? process.env;
  const roots: string[] = [];

  if (platform === "win32") {
    if (env.APPDATA) roots.push(env.APPDATA);
    if (env.LOCALAPPDATA) roots.push(env.LOCALAPPDATA);
  } else if (platform === "darwin") {
    roots.push(path.join(homeDir, "Library", "Application Support"));
  } else {
    roots.push(
      env.XDG_DATA_HOME || path.join(homeDir, ".local", "share"),
      path.join(homeDir, ".var", "app", FLATPAK_APP_ID, "data")
    );
  }

  const candidates = roots.map((root) =>
    path.join(root, APP_ID, "library.json")
  );
  const overrides = [
    options.libraryPath?.trim(),
    env.RECOMPLAUNCHER_LIBRARY_PATH?.trim(),
  ].filter((value): value is string => Boolean(value));
  for (const override of overrides) {
    candidates.unshift(
      override.toLowerCase().endsWith(".json")
        ? override
        : path.join(override, "library.json"),
      path.join(override, APP_ID, "library.json")
    );
  }

  return [...new Set(candidates)];
};

const parseLibrary = (raw: unknown): RecompLauncherLibrary | null => {
  if (!raw || typeof raw !== "object") return null;
  const installed = (raw as { installed?: unknown }).installed;
  if (!installed || typeof installed !== "object" || Array.isArray(installed)) {
    return null;
  }

  const games: Record<string, RecompLauncherInstalledGame> = {};
  for (const [key, value] of Object.entries(installed)) {
    if (!value || typeof value !== "object") continue;
    const game = value as Record<string, unknown>;
    const id = typeof game.id === "string" ? game.id : key;
    if (
      !id ||
      typeof game.name !== "string" ||
      typeof game.path !== "string" ||
      !path.isAbsolute(game.path)
    ) {
      continue;
    }
    games[key] = {
      id,
      name: game.name,
      path: game.path,
      exe: typeof game.exe === "string" ? game.exe : null,
    };
  }

  return { installed: games };
};

export const readRecompLauncherLibrary = async (
  options: RecompLauncherDiscoveryOptions = {}
): Promise<{
  library: RecompLauncherLibrary | null;
  path: string | null;
}> => {
  for (const candidate of getRecompLauncherLibraryCandidates(options)) {
    try {
      const parsed = parseLibrary(
        JSON.parse(await fsp.readFile(candidate, "utf8"))
      );
      if (parsed) return { library: parsed, path: candidate };
    } catch {
      // Not this location; try the next known data directory.
    }
  }
  return { library: null, path: null };
};

const resolveExecutable = async (
  game: RecompLauncherInstalledGame
): Promise<string | null> => {
  if (!game.exe) return null;
  const executablePath = path.isAbsolute(game.exe)
    ? game.exe
    : path.join(game.path, game.exe);
  const relative = path.relative(game.path, executablePath);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`)
  ) {
    return null;
  }
  try {
    if (!(await fsp.stat(executablePath)).isFile()) return null;
  } catch {
    return null;
  }
  return executablePath;
};

const objectIdFor = (id: string) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(id) ? `recomplauncher-${id}` : null;

/**
 * Only installed games are imported, and only when their executable exists.
 * A missing game stays in RecompLauncher; it is skipped rather than creating a
 * broken Hydra entry that cannot launch.
 */
export const toRecompLauncherProviderGames = async (
  library: RecompLauncherLibrary,
  signal?: AbortSignal,
  /** Catalogue entries keyed by library object id; artwork and metadata. */
  catalogue: ReadonlyMap<string, RecompCatalogueEntry> = new Map()
): Promise<{ games: ProviderGame[]; skipped: number }> => {
  const games: ProviderGame[] = [];
  let skipped = 0;

  for (const entry of Object.values(library.installed)) {
    signal?.throwIfAborted();
    const objectId = objectIdFor(entry.id);
    if (!objectId || !(await existingDirectory(entry.path))) {
      skipped += 1;
      continue;
    }
    const executablePath = await resolveExecutable(entry);
    if (!executablePath) {
      skipped += 1;
      continue;
    }
    games.push({
      shop: "custom",
      objectId,
      title: entry.name.trim() || entry.id,
      executablePath,
      installFolder: entry.path,
      updateAvailable: false,
      ...catalogue.get(objectId),
    });
  }

  return { games, skipped };
};

export const getRecompLauncherLibraryStatus = async (
  options: RecompLauncherDiscoveryOptions = {}
): Promise<RecompLauncherLibraryStatus> => {
  const { library, path: libraryPath } =
    await readRecompLauncherLibrary(options);
  if (!library) {
    return {
      found: false,
      path: null,
      gameCount: 0,
      selectedPath: options.libraryPath ?? null,
    };
  }
  const { games, skipped } = await toRecompLauncherProviderGames(library);
  return {
    found: true,
    path: libraryPath,
    gameCount: games.length,
    skippedCount: skipped,
    selectedPath: options.libraryPath ?? null,
  };
};

export const buildRecompLauncherImportResult = (
  result: {
    added: number;
    updated: number;
    duplicates: number;
    skipped: number;
    total: number;
  },
  pathFound: string | null
): RecompLauncherImportResult => ({
  path: pathFound,
  total: result.total,
  added: result.added,
  updated: result.updated,
  duplicates: result.duplicates,
  skipped: result.skipped,
});
