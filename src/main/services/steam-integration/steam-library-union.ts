import type { Game, SteamSourceLibraryGame } from "@types";

/**
 * Adds Steam games GNF already imported to a library read from this PC.
 *
 * Steam's local files only list apps with a manifest, so a sync without GNF's
 * own store session sees installed, queued and updating games but not the rest
 * of the account. Publishing that subset alone would let the post-sync merge
 * treat every uninstalled import as removed from Steam and hide it. The stored
 * imports are the rest of what GNF already knows, so they are sent back with
 * their last known playtime; a full web sync remains the source that can
 * shrink the library.
 *
 * Local values win for anything present in both. Deleted games and games whose
 * Steam import was already reconciled away are not resurrected.
 */
export const mergeLocalSteamLibraryWithStored = (
  local: SteamSourceLibraryGame[],
  stored: Iterable<Game>
): SteamSourceLibraryGame[] => {
  const known = new Set(local.map((game) => game.steamAppId));
  const imported: SteamSourceLibraryGame[] = [];

  for (const game of stored) {
    if (game.shop !== "steam" || game.isDeleted) continue;
    if (game.hasActiveSteamImport !== true) continue;
    if (known.has(game.objectId)) continue;

    known.add(game.objectId);
    imported.push({
      steamAppId: game.objectId,
      name: game.title,
      playTimeInSeconds: Math.max(
        0,
        Math.round((game.playTimeInMilliseconds ?? 0) / 1000)
      ),
      lastPlayedAt: game.lastTimePlayed
        ? new Date(game.lastTimePlayed).toISOString()
        : null,
    });
  }

  return imported.length > 0 ? [...local, ...imported] : local;
};
