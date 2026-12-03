import { gamesSublevel } from "@main/level";
import { importProviderGames } from "@main/services/providers/provider-contract";

import type { RecompLauncherImportResult } from "@types";
import {
  buildRecompLauncherImportResult,
  readRecompLauncherLibrary,
  toRecompLauncherProviderGames,
  type RecompLauncherDiscoveryOptions,
} from "./recomplauncher-library.js";

/**
 * Imports RecompLauncher's installed games as local Hydra entries. Existing
 * entries keep favourites, collections, artwork and playtime because the
 * provider importer merges by the stable `recomplauncher-<id>` identity.
 */
export const importRecompLauncherLibrary = async (
  options: RecompLauncherDiscoveryOptions = {}
): Promise<RecompLauncherImportResult> => {
  const { library, path } = await readRecompLauncherLibrary(options);
  if (!library) throw new Error("recomplauncher/library-not-found");

  const { games, skipped } = await toRecompLauncherProviderGames(library);
  if (games.length === 0) {
    throw new Error(
      skipped > 0
        ? "recomplauncher/no-launchable-games"
        : "recomplauncher/library-empty"
    );
  }

  const result = await importProviderGames({
    providerId: "recomplauncher",
    games,
    store: {
      existingEntries: () => gamesSublevel.iterator().all(),
      put: (key, game) => gamesSublevel.put(key, game),
    },
  });

  return buildRecompLauncherImportResult(
    { ...result, skipped: result.skipped + skipped },
    path
  );
};
