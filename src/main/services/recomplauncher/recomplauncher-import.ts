import { gamesSublevel } from "@main/level";
import { importProviderGames } from "@main/services/providers/provider-contract";

import type { RecompLauncherImportResult } from "@types";
import {
  buildRecompLauncherImportResult,
  readRecompLauncherLibrary,
  toRecompLauncherProviderGames,
  type RecompLauncherDiscoveryOptions,
} from "./recomplauncher-library.js";
import {
  RECOMP_CATALOGUE_URL,
  loadRecompCatalogue,
  type RecompCatalogueEntry,
} from "./recomplauncher-catalogue.js";

/**
 * Imports RecompLauncher's installed games as local Hydra entries. Existing
 * entries keep favourites, collections, artwork and playtime because the
 * provider importer merges by the stable `recomplauncher-<id>` identity.
 */
/** Reuse the successful catalogue read across the privileged bridge and
 * the subsequent provider import/refresh. Failed fetches are never cached. */
const CATALOGUE_CACHE_MS = 5 * 60_000;
let cachedCatalogue:
  | { expires: number; value: Map<string, RecompCatalogueEntry> }
  | undefined;
let pendingCatalogue: Promise<Map<string, RecompCatalogueEntry>> | undefined;
export const fetchRecompCatalogue = (): Promise<
  Map<string, RecompCatalogueEntry>
> => {
  if (cachedCatalogue && cachedCatalogue.expires > Date.now()) {
    return Promise.resolve(cachedCatalogue.value);
  }
  if (pendingCatalogue) return pendingCatalogue;
  pendingCatalogue = loadRecompCatalogue(async () => {
    const response = await fetch(RECOMP_CATALOGUE_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error("recomplauncher/catalogue-unavailable");
    return response.json();
  })
    .then((value) => {
      if (value.size > 0)
        cachedCatalogue = { value, expires: Date.now() + CATALOGUE_CACHE_MS };
      return value;
    })
    .finally(() => {
      pendingCatalogue = undefined;
    });
  return pendingCatalogue;
};

export const collectRecompLauncherGames = async (
  options: RecompLauncherDiscoveryOptions = {},
  signal?: AbortSignal,
  /** Skipped only when the caller already holds a fresh index. */
  catalogue?: ReadonlyMap<string, RecompCatalogueEntry>
) => {
  const { library, path } = await readRecompLauncherLibrary(options);
  if (!library) throw new Error("recomplauncher/library-not-found");

  signal?.throwIfAborted();
  const { games, skipped } = await toRecompLauncherProviderGames(
    library,
    signal,
    catalogue ?? (await fetchRecompCatalogue())
  );
  if (games.length === 0) {
    throw new Error(
      skipped > 0
        ? "recomplauncher/no-launchable-games"
        : "recomplauncher/library-empty"
    );
  }

  return { games, skipped, path };
};

export const importRecompLauncherLibrary = async (
  options: RecompLauncherDiscoveryOptions = {}
): Promise<RecompLauncherImportResult> => {
  const { games, skipped, path } = await collectRecompLauncherGames(options);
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
