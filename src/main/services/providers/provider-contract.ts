import type { Game, GameShop } from "@types";

/**
 * M1 provider contract.
 *
 * Every provider (itch.io today, more later) enumerates its library through
 * this interface. It carries:
 *  - a stable provider id and shop,
 *  - stable per-game identity so imports merge instead of duplicating,
 *  - progress reporting and cooperative cancellation for long enumerations.
 *
 * Nothing in this module may import Electron or the LevelDB layer: it is the
 * pure, unit-tested part of the provider stack.
 */

export const PROVIDER_PHASES = [
  "authenticating",
  "enumerating",
  "resolving-installs",
  "finalizing",
] as const;

export type ProviderPhase = (typeof PROVIDER_PHASES)[number];

export interface ProviderProgress {
  providerId: string;
  phase: ProviderPhase;
  /** Items handled so far in the current phase. */
  processed: number;
  /** Known total, or null when the remote source does not report one. */
  total: number | null;
}

export interface ProviderEnumerationContext {
  readonly signal: AbortSignal;
  onProgress?: (progress: ProviderProgress) => void;
}

export class ProviderCancelledError extends Error {
  constructor(readonly providerId: string) {
    super(`provider-cancelled:${providerId}`);
    this.name = "ProviderCancelledError";
  }
}

export const isProviderCancelledError = (
  error: unknown
): error is ProviderCancelledError =>
  error instanceof ProviderCancelledError ||
  (error instanceof Error && error.name === "ProviderCancelledError");

export const throwIfProviderCancelled = (
  providerId: string,
  signal: AbortSignal | undefined
): void => {
  if (signal?.aborted) throw new ProviderCancelledError(providerId);
};

/** A game as reported by a provider, before it is merged into the library. */
export interface ProviderGame {
  shop: GameShop;
  objectId: string;
  title: string;
  iconUrl?: string | null;
  coverImageUrl?: string | null;
  description?: string | null;
  developers?: string[];
  publishers?: string[];
  tags?: string[];
  /** Release date the source gives, in any unambiguous date form. */
  releaseDate?: string | null;
  /** Every real screenshot the source lists. */
  screenshots?: string[];
  /** Resolved launch executable, when the provider can find one. */
  executablePath?: string | null;
  /** Install folder, when the game is installed through the provider. */
  installFolder?: string | null;
  installedSizeInBytes?: number | null;
  /** Provider-owned install record id (itch caves), when applicable. */
  installRecordId?: string | null;
  /** Explicit install fact, when the provider can report it. */
  installed?: boolean;
  /** Local id used before this provider adopted its scoped identity. */
  legacyObjectId?: string | null;
  /** True when the provider reports an available update for an install. */
  updateAvailable?: boolean;
  /** Wall-clock time of the last provider-side change, when known. */
  updatedAt?: number | null;
}

export interface ProviderAdapter {
  /** Stable provider id; never derived from a display name. */
  readonly id: string;
  readonly shop: GameShop;
  enumerate(
    context: ProviderEnumerationContext
  ): Promise<readonly ProviderGame[]>;
}

/**
 * Normalises an object id for identity comparison. itch.io used to be stored
 * as `custom` games with an `itch-123` object id; both spellings must resolve
 * to the same identity so imports and the legacy migration cannot duplicate.
 */
export const normalizeProviderObjectId = (
  shop: GameShop,
  objectId: string
): string => {
  const trimmed = objectId.trim();

  if (shop === "itch") {
    const legacy = /^itch-(\d+)$/.exec(trimmed);
    if (legacy) return legacy[1];
  }

  return trimmed;
};

export const providerIdentityKey = (shop: GameShop, objectId: string): string =>
  `${shop}:${normalizeProviderObjectId(shop, objectId)}`;

const isLegacyItchGame = (game: Pick<Game, "shop" | "objectId">): boolean =>
  game.shop === "custom" && /^itch-\d+$/.test(game.objectId);

/**
 * All identities a stored game can be found under. A legacy itch record is
 * reachable both as `custom:itch-123` (its storage key) and as `itch:123`
 * (its canonical identity), so an import merges with it before migration runs.
 */
export const storedGameIdentityKeys = (
  game: Pick<Game, "shop" | "objectId">
): string[] => {
  if (isLegacyItchGame(game)) {
    return [
      providerIdentityKey("custom", game.objectId),
      providerIdentityKey("itch", game.objectId),
    ];
  }

  return [providerIdentityKey(game.shop, game.objectId)];
};

export type ProviderImportAction =
  | { kind: "add"; providerId: string; game: ProviderGame }
  | {
      kind: "update";
      providerId: string;
      game: ProviderGame;
      existingKey: string;
      existing: Game;
    };

export interface ProviderImportStats {
  added: number;
  updated: number;
  /** Entries reported more than once by the provider within one enumeration. */
  duplicates: number;
  /** Previously removed entries the user did not ask to restore. */
  skipped: number;
}

export interface ProviderImportPlan {
  actions: ProviderImportAction[];
  stats: ProviderImportStats;
}

const providerGameWeight = (game: ProviderGame): number => {
  let weight = 0;
  if (game.executablePath) weight += 4;
  if (game.installFolder) weight += 2;
  if (game.installedSizeInBytes != null) weight += 1;
  if (game.iconUrl) weight += 1;
  return weight;
};

/**
 * Plans an import without touching storage. Existing games merge by identity;
 * a provider entry seen twice in one run is de-duplicated, keeping the entry
 * that carries the most install information.
 */
export const planProviderImport = (
  providerId: string,
  existingGames: ReadonlyArray<readonly [string, Game]>,
  incomingGames: readonly ProviderGame[]
): ProviderImportPlan => {
  const existingByIdentity = new Map<string, { key: string; game: Game }>();

  for (const [key, game] of existingGames) {
    for (const identity of storedGameIdentityKeys(game)) {
      if (!existingByIdentity.has(identity)) {
        existingByIdentity.set(identity, { key, game });
      }
    }
  }

  const actions: ProviderImportAction[] = [];
  const actionByIdentity = new Map<string, number>();
  const stats: ProviderImportStats = {
    added: 0,
    updated: 0,
    duplicates: 0,
    skipped: 0,
  };

  for (const game of incomingGames) {
    const identity = providerIdentityKey(game.shop, game.objectId);
    const previousIndex = actionByIdentity.get(identity);

    if (previousIndex !== undefined) {
      stats.duplicates += 1;
      const previous = actions[previousIndex];
      if (
        (previous.kind === "add" || previous.kind === "update") &&
        providerGameWeight(game) > providerGameWeight(previous.game)
      ) {
        actions[previousIndex] = { ...previous, game } as ProviderImportAction;
      }
      continue;
    }

    const legacyIdentity = game.legacyObjectId
      ? providerIdentityKey(game.shop, game.legacyObjectId)
      : null;
    const existing =
      existingByIdentity.get(identity) ??
      (legacyIdentity ? existingByIdentity.get(legacyIdentity) : undefined);

    // Removing an entry is a local library decision. A later provider resync
    // must not resurrect it; only an explicit user add may clear isDeleted.
    if (existing?.game.isDeleted) {
      stats.skipped += 1;
      continue;
    }

    if (existing) {
      actions.push({
        kind: "update",
        providerId,
        game,
        existingKey: existing.key,
        existing: existing.game,
      });
      stats.updated += 1;
    } else {
      actions.push({ kind: "add", providerId, game });
      stats.added += 1;
    }

    actionByIdentity.set(identity, actions.length - 1);
  }

  return { actions, stats };
};

/**
 * Applies a provider entry to an existing library record. Provider facts win
 * for install state; everything the user owns (playtime, favourites,
 * collections, artwork, visibility) is preserved.
 */
export const mergeProviderGame = (
  existing: Game,
  incoming: ProviderGame
): Game => {
  const objectId = normalizeProviderObjectId(incoming.shop, incoming.objectId);
  const title = incoming.title.trim();
  const itch = incoming.shop === "itch";
  const itchInstalled = itch && Boolean(incoming.installRecordId);
  // A cave owned by the provider is authoritative. A manually chosen
  // executable on an uninstalled game has no cave and must be preserved;
  // only a previously provider-owned cave is cleared when the provider no
  // longer reports it.
  const itchUninstalled =
    itch &&
    (incoming.installed === false ||
      (!incoming.installRecordId && Boolean(existing.itchCaveId)));

  // For itch, the cave is the authoritative install fact. An owned game with
  // no cave was uninstalled in the itch app: keeping its old executable and
  // folder would leave a Play button that launches missing files. An installed
  // cave whose resolver found no executable is installed but not launchable,
  // so stale executable fields are cleared there too.
  const executablePath = itch
    ? itchInstalled
      ? (incoming.executablePath ?? null)
      : itchUninstalled
        ? null
        : existing.executablePath
    : (incoming.executablePath ?? existing.executablePath);
  const installFolderPath = itch
    ? itchInstalled
      ? (incoming.installFolder ?? null)
      : itchUninstalled
        ? null
        : existing.installFolderPath
    : (incoming.installFolder ?? existing.installFolderPath);

  return {
    ...existing,
    shop: incoming.shop,
    objectId,
    title: title.length > 0 ? title : existing.title,
    iconUrl: incoming.iconUrl ?? existing.iconUrl,
    // A re-sync must be able to add cover art to a record that was imported
    // before the provider catalogue had it. An existing hero (including one
    // the user picked) is never replaced.
    libraryHeroImageUrl:
      existing.libraryHeroImageUrl ?? incoming.coverImageUrl ?? null,
    // A provider catalogue's blurb is the only text a shop without a details
    // backend has; it is filled on import and kept when the provider stops
    // sending one.
    ...(incoming.description?.trim()
      ? { description: incoming.description.trim().slice(0, 100_000) }
      : {}),
    ...(incoming.developers?.length
      ? { developers: incoming.developers.slice(0, 20) }
      : {}),
    ...(incoming.publishers?.length
      ? { publishers: incoming.publishers.slice(0, 20) }
      : {}),
    ...(incoming.tags?.length ? { tags: incoming.tags.slice(0, 20) } : {}),
    ...(incoming.releaseDate?.trim()
      ? { releaseDate: incoming.releaseDate.trim().slice(0, 40) }
      : {}),
    ...(incoming.screenshots?.length
      ? { screenshots: incoming.screenshots.slice(0, 200) }
      : {}),
    executablePath,
    installFolderPath,
    installedSizeInBytes: itchUninstalled
      ? null
      : (incoming.installedSizeInBytes ?? existing.installedSizeInBytes),
    ...(itch
      ? {
          itchCaveId: itchUninstalled
            ? null
            : (incoming.installRecordId ?? existing.itchCaveId ?? null),
          itchUpdateAvailable: itchInstalled
            ? (incoming.updateAvailable ?? false)
            : itchUninstalled
              ? false
              : existing.itchUpdateAvailable,
        }
      : {}),
    ...(incoming.shop !== "itch"
      ? {
          providerUpdateAvailable: incoming.updateAvailable === true,
        }
      : {}),
  };
};

export interface CreateProviderGameOptions {
  /** Injectable clock so creates are deterministic in tests. */
  now?: Date;
}

/** Builds a brand new library record for a provider game. */
export const createProviderLibraryGame = (
  incoming: ProviderGame,
  options: CreateProviderGameOptions = {}
): Game => ({
  shop: incoming.shop,
  objectId: normalizeProviderObjectId(incoming.shop, incoming.objectId),
  title: incoming.title.trim(),
  iconUrl: incoming.iconUrl ?? null,
  logoImageUrl: null,
  libraryHeroImageUrl: incoming.coverImageUrl ?? null,
  ...(incoming.description?.trim()
    ? { description: incoming.description.trim().slice(0, 100_000) }
    : {}),
  ...(incoming.developers?.length
    ? { developers: incoming.developers.slice(0, 20) }
    : {}),
  ...(incoming.publishers?.length
    ? { publishers: incoming.publishers.slice(0, 20) }
    : {}),
  ...(incoming.tags?.length ? { tags: incoming.tags.slice(0, 20) } : {}),
  ...(incoming.releaseDate?.trim()
    ? { releaseDate: incoming.releaseDate.trim().slice(0, 40) }
    : {}),
  ...(incoming.screenshots?.length
    ? { screenshots: incoming.screenshots.slice(0, 200) }
    : {}),
  remoteId: null,
  isDeleted: false,
  playTimeInMilliseconds: 0,
  lastTimePlayed: null,
  addedToLibraryAt: options.now ?? new Date(),
  favorite: false,
  ...(incoming.executablePath
    ? { executablePath: incoming.executablePath }
    : {}),
  ...(incoming.installFolder
    ? { installFolderPath: incoming.installFolder }
    : {}),
  ...(incoming.installedSizeInBytes != null
    ? { installedSizeInBytes: incoming.installedSizeInBytes }
    : {}),
  ...(incoming.shop === "itch" && incoming.installRecordId
    ? { itchCaveId: incoming.installRecordId }
    : {}),
  ...(incoming.shop === "itch"
    ? { itchUpdateAvailable: incoming.updateAvailable === true }
    : {}),
  ...(incoming.shop !== "itch"
    ? { providerUpdateAvailable: incoming.updateAvailable === true }
    : {}),
});

export interface ProviderImportStore {
  existingEntries(): Promise<Array<[string, Game]>>;
  put(key: string, game: Game): Promise<void>;
  /** Removes a superseded key (legacy `custom:itch-*` records). */
  del?(key: string): Promise<void>;
}

export interface ProviderImportResult extends ProviderImportStats {
  providerId: string;
  total: number;
}

/** Writes a planned import. Never deletes or hides existing games. */
export const importProviderGames = async (options: {
  providerId: string;
  games: readonly ProviderGame[];
  store: ProviderImportStore;
  now?: Date;
  signal?: AbortSignal;
}): Promise<ProviderImportResult> => {
  const existing = await options.store.existingEntries();
  const plan = planProviderImport(options.providerId, existing, options.games);

  for (const action of plan.actions) {
    throwIfProviderCancelled(options.providerId, options.signal);
    const canonicalKey = providerIdentityKey(
      action.game.shop,
      action.game.objectId
    );

    if (action.kind === "add") {
      await options.store.put(
        canonicalKey,
        createProviderLibraryGame(action.game, { now: options.now })
      );
      continue;
    }

    await options.store.put(
      canonicalKey,
      mergeProviderGame(action.existing, action.game)
    );

    // A legacy `custom:itch-*` record updated in place must not leave a
    // stale duplicate behind.
    if (action.existingKey !== canonicalKey) {
      await options.store.del?.(action.existingKey);
    }
  }

  return {
    providerId: options.providerId,
    ...plan.stats,
    total: options.games.length,
  };
};
