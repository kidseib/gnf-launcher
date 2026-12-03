import {
  throwIfProviderCancelled,
  type ProviderAdapter,
  type ProviderEnumerationContext,
  type ProviderGame,
  type ProviderProgress,
} from "../providers/provider-contract.js";
import type { ItchCaveInfo, ItchOwnedGame } from "./butler-messages.js";

const OWNED_KEYS_PAGE_SIZE = 100;

export interface ItchOwnedKeysPage {
  items: ItchOwnedGame[];
  nextCursor: string | null;
}

/**
 * The butlerd surface used by the provider. It is an interface so the provider
 * logic can be proven with injected fakes in an environment where the butler
 * binary cannot run.
 */
export interface ItchButlerApi {
  loginWithApiKey(apiKey: string): Promise<{ profileId: number }>;
  fetchOwnedKeys(input: {
    profileId: number;
    limit: number;
    cursor?: string;
    fresh: boolean;
  }): Promise<ItchOwnedKeysPage>;
  fetchCaves(): Promise<ItchCaveInfo[]>;
  /** Returns the cave ids that have an update available. */
  checkUpdates(caveIds: readonly string[]): Promise<string[]>;
}

export interface ItchProviderOptions {
  api: ItchButlerApi;
  apiKey: string;
  resolveExecutable?: (input: {
    installFolder: string;
    gameTitle: string;
  }) => Promise<string | null>;
  onWarning?: (message: string, error?: unknown) => void;
}

const report = (
  context: ProviderEnumerationContext,
  progress: ProviderProgress
) => context.onProgress?.(progress);

/**
 * Enumerates the user's itch.io library through butlerd:
 * login → owned keys (paged) → caves (installed state) → update check →
 * executable resolution for installed games.
 *
 * A failure to read install state is surfaced as a warning and the import
 * continues with library-only data; a login/enumeration failure propagates, so
 * the UI never reports a successful import that did not happen.
 */
export const createItchProvider = (
  options: ItchProviderOptions
): ProviderAdapter => ({
  id: "itch",
  shop: "itch",
  async enumerate(context) {
    const warn = options.onWarning ?? (() => {});

    report(context, {
      providerId: "itch",
      phase: "authenticating",
      processed: 0,
      total: null,
    });

    throwIfProviderCancelled("itch", context.signal);

    const { profileId } = await options.api.loginWithApiKey(options.apiKey);

    const games = new Map<number, ItchOwnedGame>();
    const cursors = new Set<string>();
    let cursor: string | null = null;

    do {
      throwIfProviderCancelled("itch", context.signal);

      const page = await options.api.fetchOwnedKeys({
        profileId,
        limit: OWNED_KEYS_PAGE_SIZE,
        cursor: cursor ?? undefined,
        fresh: true,
      });

      for (const game of page.items) {
        if (!games.has(game.id)) games.set(game.id, game);
      }

      report(context, {
        providerId: "itch",
        phase: "enumerating",
        processed: games.size,
        total: null,
      });

      cursor = page.nextCursor;

      if (cursor) {
        if (cursors.has(cursor)) throw new Error("itch-pagination-loop");
        cursors.add(cursor);
      }
    } while (cursor);

    throwIfProviderCancelled("itch", context.signal);

    const library = Array.from(games.values());

    report(context, {
      providerId: "itch",
      phase: "resolving-installs",
      processed: 0,
      total: library.length,
    });

    let caves: ItchCaveInfo[] = [];
    try {
      caves = await options.api.fetchCaves();
    } catch (error) {
      warn("Could not read itch.io install state", error);
    }

    const caveByGameId = new Map<number, ItchCaveInfo>();
    for (const cave of caves) {
      if (!caveByGameId.has(cave.gameId)) caveByGameId.set(cave.gameId, cave);
    }

    let updatedCaveIds = new Set<string>();
    if (caves.length > 0) {
      try {
        updatedCaveIds = new Set(
          await options.api.checkUpdates(caves.map((cave) => cave.caveId))
        );
      } catch (error) {
        warn("Could not check itch.io updates", error);
      }
    }

    const result: ProviderGame[] = [];
    let processed = 0;

    for (const game of library) {
      throwIfProviderCancelled("itch", context.signal);

      const cave = caveByGameId.get(game.id);
      let executablePath: string | null = null;

      if (cave && options.resolveExecutable) {
        try {
          executablePath = await options.resolveExecutable({
            installFolder: cave.installFolder,
            gameTitle: game.title,
          });
        } catch (error) {
          warn(`Could not resolve the executable for ${game.title}`, error);
        }
      }

      result.push({
        shop: "itch",
        objectId: String(game.id),
        title: game.title,
        iconUrl: game.coverUrl,
        coverImageUrl: game.coverUrl,
        executablePath,
        installFolder: cave?.installFolder ?? null,
        installedSizeInBytes: cave?.installedSizeInBytes ?? null,
        installRecordId: cave?.caveId ?? null,
        installed: Boolean(cave),
        updateAvailable: cave ? updatedCaveIds.has(cave.caveId) : false,
      });

      processed += 1;
      report(context, {
        providerId: "itch",
        phase: "resolving-installs",
        processed,
        total: library.length,
      });
    }

    throwIfProviderCancelled("itch", context.signal);

    report(context, {
      providerId: "itch",
      phase: "finalizing",
      processed: result.length,
      total: result.length,
    });

    return result;
  },
});
