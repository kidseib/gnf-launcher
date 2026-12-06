import type { Game } from "@types";

import type { RecompCatalogueEntry } from "./recomplauncher-catalogue.js";

/**
 * Filling a RecompLauncher game's missing artwork and metadata from the public
 * catalogue.
 *
 * Imported games can be missing art for two reasons: they were imported before
 * the catalogue join existed, or the import ran while the catalogue was
 * unreachable. Both leave a record with no cover, so the fix is a plain
 * "fill what is empty" merge that can run as often as the user likes.
 *
 * Only the three artwork fields exist on a library record. A text blurb is
 * read from the catalogue at display time instead, because a library record
 * has nowhere to keep one and a description invented on the record would
 * replace a real shop description later.
 *
 * Nothing a user set is ever replaced: a non-empty cover, icon or logo is
 * kept. Launch paths, install folders, favourites and playtime are not part
 * of the merge at all.
 */
export const mergeRecompCatalogueEntry = (
  game: Game,
  entry: RecompCatalogueEntry
): Game => {
  const next: Game = Object.assign({}, game) as Game;
  const iconEmpty = !game.iconUrl;
  const logoEmpty = !(game.logoImageUrl as string | null);

  if (!game.libraryHeroImageUrl && entry.coverImageUrl) {
    next.libraryHeroImageUrl = entry.coverImageUrl;
  }
  if (iconEmpty && entry.iconUrl) next.iconUrl = entry.iconUrl;
  // Older records can hold null here even though the current type does not.
  // A game that already shows a chosen icon must not also gain a logo.
  if (iconEmpty && logoEmpty && entry.iconUrl) {
    next.logoImageUrl = entry.iconUrl;
  }

  return next;
};

const ARTWORK_KEYS = [
  "libraryHeroImageUrl",
  "iconUrl",
  "logoImageUrl",
] as const;

/** True when the merge would change something worth writing. */
export const recompMetadataChanged = (before: Game, after: Game) =>
  ARTWORK_KEYS.some((key) => before[key] !== after[key]);

/**
 * The catalogue id for a library object id. Imported games are stored as
 * `recomplauncher-<catalogue id>`; anything else is not ours to touch.
 */
export const recompCatalogueKeyForObjectId = (
  objectId: string
): string | null => {
  const prefix = "recomplauncher-";
  if (!objectId.startsWith(prefix) || objectId.length <= prefix.length) {
    return null;
  }
  return objectId.slice(prefix.length);
};
