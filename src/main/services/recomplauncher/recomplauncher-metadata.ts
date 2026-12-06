import type { Game } from "@types";

import type { RecompCatalogueEntry } from "./recomplauncher-catalogue.js";

/**
 * Filling a RecompLauncher game's missing artwork and metadata from the public
 * catalogue.
 *
 * Imported games can be missing this for three reasons: they were imported
 * before the catalogue join existed, the import ran while the catalogue was
 * unreachable, or the plugin import path supplied none. The fix is one
 * "fill what is empty" merge, used by the import, by discovery and by the
 * explicit "Update art & metadata" action, so all three behave identically.
 *
 * Nothing a user set is ever replaced: a cover, icon, logo, description,
 * developer or tag list that already exists is kept. Launch paths, install
 * folders, favourites and playtime are not part of the merge at all.
 */
export const mergeRecompCatalogueEntry = (
  game: Game,
  entry: RecompCatalogueEntry
): Game => {
  // Spread first, fields assigned: assigning through the interface type keeps
  // these writes inside Game instead of creating loose keys.
  const next: Game = { ...game };

  if (!game.libraryHeroImageUrl && entry.coverImageUrl) {
    next.libraryHeroImageUrl = entry.coverImageUrl;
  }

  if (!game.iconUrl && entry.iconUrl) next.iconUrl = entry.iconUrl;
  // Each field is filled independently. Older records can hold null here even
  // though the current type does not, so the null check stays.
  if (!(game.logoImageUrl as string | null) && entry.iconUrl) {
    next.logoImageUrl = entry.iconUrl;
  }

  if (!game.description?.trim() && entry.description) {
    next.description = entry.description;
  }
  if (!game.developers?.length && entry.developers?.length) {
    next.developers = [...entry.developers];
  }
  if (!game.tags?.length && entry.tags?.length) {
    next.tags = [...entry.tags];
  }

  return next;
};

const sameList = (before?: string[], after?: string[]) =>
  (before?.join("\u0000") ?? "") === (after?.join("\u0000") ?? "");

/** True when the merge would change something worth writing. */
export const recompMetadataChanged = (before: Game, after: Game) =>
  before.libraryHeroImageUrl !== after.libraryHeroImageUrl ||
  before.iconUrl !== after.iconUrl ||
  before.logoImageUrl !== after.logoImageUrl ||
  (before.description ?? "") !== (after.description ?? "") ||
  !sameList(before.developers, after.developers) ||
  !sameList(before.tags, after.tags);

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
