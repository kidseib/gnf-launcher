import type { Game } from "@types";
import {
  providerIdentityKey,
  type ProviderGame,
} from "../providers/provider-contract.js";
import type { RecompCatalogueEntry } from "./recomplauncher-catalogue.js";

/**
 * Artwork and metadata for games that were imported before the catalogue join
 * existed. The merge path only runs on import; a re-import is not something a
 * user should have to know about, so discovery fills the gaps in place.
 *
 * Only empty fields are written. A launch path, install folder, favourite,
 * playtime, collection or artwork a user set is never replaced, and a game with
 * everything already present is not rewritten at all.
 */
const mergeCatalogueEntry = (game: Game, entry: RecompCatalogueEntry): Game => {
  const next: Game = { ...game };

  if (!game.libraryHeroImageUrl && entry.coverImageUrl) {
    next.libraryHeroImageUrl = entry.coverImageUrl;
  }
  if (!game.iconUrl && entry.iconUrl) next.iconUrl = entry.iconUrl;
  // Older records can hold null here even though the current type does not.
  if (!(game.logoImageUrl as string | null) && entry.iconUrl) {
    next.logoImageUrl = entry.iconUrl;
  }

  return next;
};

const changed = (before: Game, after: Game) =>
  before.iconUrl !== after.iconUrl ||
  before.libraryHeroImageUrl !== after.libraryHeroImageUrl ||
  before.logoImageUrl !== after.logoImageUrl;

export interface RecompEnrichmentStore {
  existingEntries(): Promise<Array<[string, Game]>>;
  put(key: string, game: Game): Promise<void>;
  del?(key: string): Promise<void>;
}

export const enrichRecompLauncherGames = async ({
  games,
  catalogue,
  store,
  signal,
}: {
  /** The installed games as discovery just resolved them. */
  games: readonly ProviderGame[];
  catalogue: ReadonlyMap<string, RecompCatalogueEntry>;
  store: RecompEnrichmentStore;
  signal?: AbortSignal;
}): Promise<{ enriched: number }> => {
  if (catalogue.size === 0) return { enriched: 0 };

  const target = store;

  const usable = games
    .map((game) => {
      const entry = catalogue.get(game.objectId);
      if (!entry) return null;
      // The provider identity, not the raw key, is what the import wrote.
      return { key: providerIdentityKey(game.shop, game.objectId), entry };
    })
    .filter((item): item is { key: string; entry: RecompCatalogueEntry } =>
      Boolean(item)
    );
  if (usable.length === 0) return { enriched: 0 };

  const wanted = new Map(usable.map((item) => [item.key, item.entry]));
  const existing = await target.existingEntries();
  let enriched = 0;

  for (const [storedKey, game] of existing) {
    signal?.throwIfAborted();
    const entry =
      wanted.get(storedKey) ??
      wanted.get(providerIdentityKey(game.shop, game.objectId));
    if (!entry || game.isDeleted) continue;

    const next = mergeCatalogueEntry(game, entry);
    if (!changed(game, next)) continue;
    await target.put(storedKey, next);
    enriched += 1;
  }

  return { enriched };
};
