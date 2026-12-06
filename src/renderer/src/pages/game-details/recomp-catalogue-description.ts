/**
 * Description for a RecompLauncher game.
 *
 * GNF has no shop-details backend for `custom` games, so the game page has
 * nothing to show under "About". The blurb lives in RecompLauncher's public
 * catalogue (the same file the import reads), keyed by the catalogue id that
 * is already part of the library object id.
 *
 * A description stored on the record wins: that is what the import wrote, and
 * a user-edited one would live there too.
 */
export const RECOMP_CATALOGUE_URL =
  "https://recomplauncher.com/pc-catalog-web.json";

const CORE_SHOPS = new Set(["steam", "epic", "itch", "launchbox"]);

export const recompCatalogueIdForGame = (game: {
  shop: string;
  objectId: string;
}): string | null => {
  if (CORE_SHOPS.has(game.shop)) return null;
  const prefix = "recomplauncher-";
  if (!game.objectId.startsWith(prefix)) return null;
  const id = game.objectId.slice(prefix.length).trim();
  return id.length > 0 ? id : null;
};

/** Reads the blurb for one catalogue id; any failure is "no description". */
export const fetchRecompCatalogueDescription = async (
  id: string,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> => {
  try {
    const response = await fetchImpl(RECOMP_CATALOGUE_URL, {
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const apps =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as { apps?: unknown }).apps
        : null;
    if (!Array.isArray(apps)) return null;
    for (const app of apps) {
      if (!app || typeof app !== "object") continue;
      const record = app as { id?: unknown; blurb?: unknown };
      if (record.id !== id) continue;
      const blurb = typeof record.blurb === "string" ? record.blurb.trim() : "";
      return blurb.length > 0 ? blurb.slice(0, 2_000) : null;
    }
    return null;
  } catch {
    return null;
  }
};
