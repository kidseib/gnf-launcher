/**
 * Joining RecompLauncher's installed games to its public PC catalogue.
 *
 * The installed library and the catalogue are separate sources, and a manual
 * import used to write installed games with no artwork or metadata because
 * nothing tied them together. The catalogue's `id` is the same stable id an
 * install is stored under, so an installed game and its catalogue entry share
 * the library object id `recomplauncher-<id>`.
 *
 * Everything here is pure: the caller supplies the catalogue fetch, so the join
 * is testable offline and a catalogue outage can never fail an import.
 */

export interface RecompCatalogueEntry {
  /** Records contributed by the join; omitted fields are left untouched. */
  coverImageUrl?: string;
  iconUrl?: string;
  description?: string;
  developers?: string[];
  publishers?: string[];
  tags?: string[];
  releaseDate?: string;
  /** Real screenshots the catalogue lists, from RecompLauncher's own site. */
  screenshots?: string[];
}

export const RECOMP_CATALOGUE_URL =
  "https://recomplauncher.com/pc-catalog-web.json";
export const RECOMP_ARTWORK_ORIGIN = "https://recomplauncher.com";
const MAX_APPS = 10_000;
const ARTWORK_HOSTS = new Set([
  "recomplauncher.com",
  "www.recomplauncher.com",
  "recompstore.com",
  "www.recompstore.com",
]);

const text = (value: unknown, maxLength: number): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
};

export const recomplannerCatalogueId = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(value)
    ? value
    : null;

/** Artwork must come from RecompLauncher's own site, over HTTPS. */
export const resolveRecompArtwork = (value: unknown): string | null => {
  if (typeof value !== "string" || value.length === 0) return null;
  try {
    const url = new URL(value, RECOMP_ARTWORK_ORIGIN);
    if (
      url.protocol !== "https:" ||
      !ARTWORK_HOSTS.has(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
};

const dateText = (value: unknown): string | null => {
  const raw = text(value, 40);
  if (!raw || Number.isNaN(Date.parse(raw))) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw;
};

const screenshotList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      const candidate =
        typeof entry === "string"
          ? entry
          : entry && typeof entry === "object"
            ? (entry as Record<string, unknown>).url
            : null;
      return resolveRecompArtwork(candidate);
    })
    .filter((url): url is string => Boolean(url))
    .slice(0, 200);
};

const entryFromApp = (app: Record<string, unknown>): RecompCatalogueEntry => {
  const cover =
    resolveRecompArtwork(app.project_cover) ??
    resolveRecompArtwork(app.cover) ??
    resolveRecompArtwork(app.project_grid);
  const icon =
    resolveRecompArtwork(app.project_icon) ?? resolveRecompArtwork(app.icon);
  const about = app.about as
    | { summary?: unknown; developer?: unknown; publisher?: unknown }
    | undefined;
  const blurb =
    text(app.blurb, 100_000) ??
    text(app.description, 100_000) ??
    text(about?.summary, 100_000);
  const author = text(app.author, 200) ?? text(about?.developer, 200);
  const publisher = text(app.publisher, 200) ?? text(about?.publisher, 200);
  const releaseDate =
    dateText(app.released) ??
    dateText(app.released_at) ??
    dateText(app.release_date);
  const screenshots = screenshotList(
    app.screenshots ?? app.project_screenshots
  );
  const tags = Array.isArray(app.tags)
    ? app.tags
        .map((tag) => text(tag, 48))
        .filter((tag): tag is string => Boolean(tag))
        .slice(0, 20)
    : [];

  return {
    ...(cover ? { coverImageUrl: cover } : {}),
    ...(icon ? { iconUrl: icon } : {}),
    ...(blurb ? { description: blurb } : {}),
    ...(author ? { developers: [author] } : {}),
    ...(publisher ? { publishers: [publisher] } : {}),
    ...(releaseDate ? { releaseDate } : {}),
    ...(screenshots.length > 0 ? { screenshots } : {}),
    ...(tags.length > 0 ? { tags } : {}),
  };
};

/**
 * Indexes the catalogue by library object id. A duplicate id keeps the first
 * entry, because the catalogue is ordered by relevance downstream.
 */
export const indexRecompCatalogue = (
  payload: unknown
): Map<string, RecompCatalogueEntry> => {
  const index = new Map<string, RecompCatalogueEntry>();
  const apps =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as { apps?: unknown }).apps
      : null;
  if (!Array.isArray(apps) || apps.length > MAX_APPS) return index;

  for (const app of apps) {
    if (!app || typeof app !== "object") continue;
    const record = app as Record<string, unknown>;
    const id = recomplannerCatalogueId(record.id);
    if (!id) continue;
    const objectId = `recomplauncher-${id}`;
    if (index.has(objectId)) continue;
    index.set(objectId, entryFromApp(record));
  }
  return index;
};

export type RecompCatalogueFetch = () => Promise<unknown>;

export {
  mergeRecompCatalogueEntry,
  recompCatalogueKeyForObjectId,
  recompMetadataChanged,
} from "./recomplauncher-metadata.js";

/**
 * Fetches the catalogue once. Any failure yields an empty index: an import or
 * a metadata pass must still succeed without artwork rather than fail, and the
 * next refresh retries.
 */
export const loadRecompCatalogue = async (
  fetchJson: RecompCatalogueFetch
): Promise<Map<string, RecompCatalogueEntry>> => {
  try {
    return indexRecompCatalogue(await fetchJson());
  } catch {
    return new Map();
  }
};
