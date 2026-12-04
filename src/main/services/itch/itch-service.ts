import fs from "node:fs";
import { shell } from "electron";
import {
  db,
  downloadsSublevel,
  gamesArtworkSelectionSublevel,
  gamesShopAssetsSublevel,
  gamesSublevel,
  levelKeys,
} from "@main/level";
import type { Game } from "@types";
import { launchGame } from "@main/helpers";
import { logger } from "@main/services/logger";
import { updateGameRecord } from "@main/services/game-record-updater";
import {
  importProviderGames,
  type ProviderImportResult,
  type ProviderProgress,
} from "../providers/provider-contract.js";
import {
  ITCH_LEGACY_MIGRATION_VERSION,
  migrateLegacyItchGames,
  type ItchMigrationReport,
} from "./itch-legacy-migration.js";
import { resolveItchExecutable } from "./itch-executable.js";
import { createNodeItchDirectoryReader } from "./itch-executable-node.js";
import { createItchProvider } from "./itch-provider.js";
import { ensureButlerExecutable } from "./butler-manager.js";
import { withButlerSession } from "./butler-session.js";
import type { ItchCaveInfo, ItchOwnedGame } from "./butler-messages.js";

const directoryReader = createNodeItchDirectoryReader();

export const runItchLegacyMigration =
  async (): Promise<ItchMigrationReport> => {
    const report = await migrateLegacyItchGames({
      games: {
        entries: () => gamesSublevel.iterator().all(),
        get: (key) => gamesSublevel.get(key),
        put: (key, game) => gamesSublevel.put(key, game),
        del: (key) => gamesSublevel.del(key),
      },
      downloads: downloadsSublevel,
      shopAssets: gamesShopAssetsSublevel,
      artworkSelections: gamesArtworkSelectionSublevel,
    });

    if (report.migrated + report.merged > 0) {
      logger.info("[itch] migrated legacy itch.io library records", report);
    }

    return report;
  };

/**
 * Runs the migration once per launch. It is idempotent, so a failed marker
 * write only costs a no-op scan on the next start.
 */
export const migrateItchLibraryOnStartup = async (): Promise<void> => {
  const completedVersion = await db
    .get<string, number>(levelKeys.itchLegacyMigration, {
      valueEncoding: "json",
    })
    .catch(() => undefined);

  if (completedVersion === ITCH_LEGACY_MIGRATION_VERSION) return;

  try {
    await runItchLegacyMigration();
    await db.put(levelKeys.itchLegacyMigration, ITCH_LEGACY_MIGRATION_VERSION, {
      valueEncoding: "json",
    });
  } catch (error) {
    logger.error("[itch] legacy library migration failed", error);
  }
};

export interface ItchImportResult extends ProviderImportResult {
  owned: number;
  installed: number;
}

export const importItchLibraryWithButler = async (options: {
  apiKey: string;
  butlerExecutable: string;
  signal?: AbortSignal;
  onProgress?: (progress: ProviderProgress) => void;
}): Promise<ItchImportResult> => {
  // The provider is handed the butler API while the daemon is alive, so the
  // whole enumeration happens inside one session.
  const games = await withButlerSession(
    {
      butlerExecutable: options.butlerExecutable,
      signal: options.signal,
    },
    (api) => {
      const provider = createItchProvider({
        api,
        apiKey: options.apiKey,
        resolveExecutable: ({ installFolder, gameTitle }) =>
          resolveItchExecutable({
            installFolder,
            gameTitle,
            platform: process.platform,
            reader: directoryReader,
          }),
        onWarning: (message, error) => logger.warn(`[itch] ${message}`, error),
      });

      return provider.enumerate({
        signal: options.signal ?? new AbortController().signal,
        onProgress: options.onProgress,
      });
    }
  );

  const result = await importProviderGames({
    providerId: "itch",
    games,
    store: {
      existingEntries: () => gamesSublevel.iterator().all(),
      put: (key, game) => gamesSublevel.put(key, game),
    },
  });

  return {
    ...result,
    owned: games.length,
    installed: games.filter((game) => Boolean(game.installFolder)).length,
  };
};

export interface ItchLibrarySnapshot {
  games: ItchOwnedGame[];
  caves: ItchCaveInfo[];
  updatedCaveIds: string[];
  executables: Record<string, string | null>;
  warnings: string[];
}

/**
 * Raw library transport for the bundled provider plugin. The plugin owns the
 * mapping and merge decisions; this function only talks to the privileged
 * Butler dependency and resolves paths. It deliberately returns raw records so
 * a plugin does not have to be given filesystem or process access.
 */
export const collectItchLibrarySnapshot = async (options: {
  apiKey: string;
  signal?: AbortSignal;
}): Promise<ItchLibrarySnapshot> => {
  options.signal?.throwIfAborted();
  const butlerExecutable = await ensureButlerExecutable(options.signal);
  options.signal?.throwIfAborted();
  return withButlerSession(
    { butlerExecutable, signal: options.signal },
    async (api) => {
      const warnings: string[] = [];
      const { profileId } = await api.loginWithApiKey(options.apiKey);
      const games = new Map<number, ItchOwnedGame>();
      const cursors = new Set<string>();
      let cursor: string | null = null;

      do {
        const page = await api.fetchOwnedKeys({
          profileId,
          limit: 100,
          cursor: cursor ?? undefined,
          fresh: true,
        });
        for (const game of page.items) {
          if (!games.has(game.id)) games.set(game.id, game);
        }
        cursor = page.nextCursor;
        if (cursor) {
          if (cursors.has(cursor)) throw new Error("itch-pagination-loop");
          cursors.add(cursor);
        }
      } while (cursor);

      let caves: ItchCaveInfo[] = [];
      try {
        caves = await api.fetchCaves();
      } catch {
        warnings.push("Could not read itch.io install state");
      }

      let updatedCaveIds: string[] = [];
      if (caves.length > 0) {
        try {
          updatedCaveIds = await api.checkUpdates(
            caves.map((cave) => cave.caveId)
          );
        } catch {
          warnings.push("Could not check itch.io updates");
        }
      }

      const executables: Record<string, string | null> = {};
      for (const cave of caves) {
        options.signal?.throwIfAborted();
        const game = games.get(cave.gameId);
        if (!game || executables[String(cave.gameId)] !== undefined) continue;
        executables[String(cave.gameId)] = await resolveItchExecutable({
          installFolder: cave.installFolder,
          gameTitle: game.title,
          platform: process.platform,
          reader: directoryReader,
        }).catch(() => null);
      }

      return {
        games: Array.from(games.values()),
        caves,
        updatedCaveIds,
        executables,
        warnings,
      };
    }
  );
};

export const isItchObjectId = (value: string): boolean =>
  /^[1-9]\d{0,15}$/.test(value);

/** Accepts both the canonical numeric id and the legacy `itch-<id>` spelling. */
export const normalizeItchObjectId = (value: string): string =>
  value.trim().replace(/^itch-/, "");

/**
 * Launches an installed itch game through the existing launch service, so
 * playtime, cloud saves and the game launcher window behave exactly as they do
 * for every other shop. A game that is not installed falls back to the itch app.
 */
export const launchItchGame = async (
  objectId: string,
  { allowInstall = true } = {}
): Promise<boolean> => {
  const gameKey = levelKeys.game("itch", objectId);
  const game = await gamesSublevel.get(gameKey);

  if (!game || game.isDeleted) {
    throw new Error("This itch.io game is not in your library.");
  }

  const executablePath = await resolveInstalledItchExecutable(game, objectId);

  if (executablePath) {
    await launchGame({ shop: "itch", objectId, executablePath });
    return true;
  }

  if (!allowInstall) {
    throw new Error(
      "Enable the itch.io plugin in Settings → Plugins to install this game."
    );
  }
  await shell.openExternal(
    `itch://install?game_id=${encodeURIComponent(objectId)}&launch`
  );
  return false;
};

const resolveInstalledItchExecutable = async (
  game: Game,
  objectId: string
): Promise<string | null> => {
  if (game.executablePath && fs.existsSync(game.executablePath)) {
    return game.executablePath;
  }

  const installFolder = game.installFolderPath;
  if (!installFolder || !fs.existsSync(installFolder)) return null;

  const resolved = await resolveItchExecutable({
    installFolder,
    gameTitle: game.title,
    platform: process.platform,
    reader: directoryReader,
  });

  if (resolved) {
    await updateGameRecord(levelKeys.game("itch", objectId), {
      executablePath: resolved,
      executablePathUpdatedAt: new Date(),
    }).catch((error) =>
      logger.warn("[itch] could not persist the resolved executable", error)
    );
  }

  return resolved;
};
