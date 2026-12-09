import type { CatalogueSearchResult, LibraryGame } from "@types";

const normalized = (value: string) => value.trim().toLocaleLowerCase();
const identity = (game: { shop: string; objectId: string }) =>
  `${game.shop}:${game.objectId}`;

/** A local title match does not depend on the remote Hydra catalogue. */
export const matchLocalLibrary = (
  library: readonly LibraryGame[],
  query: string,
  limit: number,
  fuzzy = false
): LibraryGame[] => {
  const needle = normalized(query);
  if (needle.length < 2) return [];
  const seen = new Set<string>();
  const ranked: Array<{ game: LibraryGame; rank: number }> = [];
  for (const game of library) {
    if (!game.title || game.isDeleted) continue;
    const key = identity(game);
    if (seen.has(key)) continue;
    const title = normalized(game.title);
    const rank =
      title === needle
        ? 0
        : title.startsWith(needle)
          ? 1
          : title.includes(needle)
            ? 2
            : 3;
    if (rank === 3) {
      if (!fuzzy) continue;
      let index = 0;
      for (const letter of title) {
        if (letter === needle[index]) index++;
        if (index === needle.length) break;
      }
      if (index !== needle.length) continue;
    }
    seen.add(key);
    ranked.push({ game, rank });
  }
  return ranked
    .sort((left, right) => left.rank - right.rank)
    .slice(0, limit)
    .map(({ game }) => game);
};

/** Display local provider/custom matches separately from API-filtered pages.
 * They are real existing library records and retain their operational ID. */
export const localProviderCatalogueMatches = (
  library: readonly LibraryGame[],
  query: string,
  remote: readonly CatalogueSearchResult[],
  limit = 20
): CatalogueSearchResult[] => {
  const remoteIds = new Set(remote.map(identity));
  return matchLocalLibrary(
    library.filter(
      (game) => game.shop === "custom" && !remoteIds.has(identity(game))
    ),
    query,
    limit
  ).map((game) => ({
    id: `library:${game.id}`,
    shop: game.shop,
    objectId: game.objectId,
    title: game.title,
    genres: [],
    releaseYear: null,
    libraryImageUrl:
      game.customCoverImageUrl ??
      game.libraryImageUrl ??
      game.libraryHeroImageUrl ??
      game.iconUrl,
    downloadSources: game.downloadSources ?? [],
    ...(game.platform ? { platform: game.platform } : {}),
  }));
};
