import type { Game } from "@types";
import {
  providerIdentityKey,
  type ProviderGame,
} from "../providers/provider-contract.js";
import type { RecompCatalogueEntry } from "./recomplauncher-catalogue.js";
import {
  mergeRecompCatalogueEntry,
  recompMetadataChanged,
  recompCatalogueKeyForObjectId,
} from "./recomplauncher-metadata.js";

/**
 * Artwork and metadata for games that were imported before the catalogue join
 * existed. The merge path only runs on import; a re-import is not something a
 * user should have to know about, so discovery fills the gaps in place.
 *
 * This is the same merge the update action uses: only empty fields are written,
 * so a launch path, install folder, favourite, playtime, collection, artwork or
 * description a user set is never replaced.
 */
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
    const id =
      game.shop === "custom"
        ? recompCatalogueKeyForObjectId(game.objectId)
        : null;
    const entry =
      id !== null
        ? wanted.get(providerIdentityKey("custom", `recomplauncher-${id}`))
        : null;
    if (!entry || game.isDeleted) continue;

    const next = mergeRecompCatalogueEntry(game, entry);
    if (!recompMetadataChanged(game, next)) continue;
    await target.put(storedKey, next);
    enriched += 1;
  }

  return { enriched };
};

/** Existing signed packages can omit metadata returned by the host bridge.
 * Fill it before persisting the provider's library import, without changing
 * package contents, identity, ownership, or a field the provider did supply. */
export const fillRecompProviderMetadata = (
  games: readonly ProviderGame[],
  catalogue: ReadonlyMap<string, RecompCatalogueEntry>
): ProviderGame[] =>
  games.map((game) => {
    const id =
      game.shop === "custom"
        ? recompCatalogueKeyForObjectId(game.objectId)
        : null;
    const source =
      id === null ? undefined : catalogue.get(`recomplauncher-${id}`);
    if (!source) return game;
    return {
      ...game,
      coverImageUrl: game.coverImageUrl ?? source.coverImageUrl,
      iconUrl: game.iconUrl ?? source.iconUrl,
      description: game.description?.trim()
        ? game.description
        : source.description,
      developers: game.developers?.length ? game.developers : source.developers,
      publishers: game.publishers?.length ? game.publishers : source.publishers,
      releaseDate: game.releaseDate ?? source.releaseDate,
      screenshots: game.screenshots?.length
        ? game.screenshots
        : source.screenshots,
      tags: game.tags?.length ? game.tags : source.tags,
    };
  });
