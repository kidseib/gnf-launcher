import type { Game } from "@types";
import { normalizeProviderObjectId } from "../providers/provider-contract.js";

/**
 * Converts records written by the first itch.io preview (stored as
 * `shop: "custom"`, object id `itch-<gameId>`, LevelDB key `custom:itch-<id>`)
 * into first-class itch games (`shop: "itch"`, object id `<gameId>`,
 * key `itch:<id>`).
 *
 * Guarantees:
 *  - no field is dropped: the record is carried over as-is except for the
 *    identity fields, and a merge keeps user state from both records;
 *  - idempotent: after the first run no legacy records remain, so a second run
 *    performs no writes (proven by a test that runs it twice);
 *  - non-destructive: keyed side records (downloads, shop assets, artwork
 *    selections) move with the game, and an existing target record wins;
 *  - non-itch data is never read, written or deleted.
 */

export const ITCH_LEGACY_OBJECT_ID_PATTERN = /^itch-(\d+)$/;

export const ITCH_LEGACY_MIGRATION_VERSION = 1;

export interface MigrationKeyedRecord {
  shop: string;
  objectId: string;
}

export interface MigrationKeyedStore {
  get(key: string): Promise<MigrationKeyedRecord | undefined>;
  put(key: string, value: MigrationKeyedRecord): Promise<void>;
  del(key: string): Promise<void>;
}

export interface ItchMigrationStores {
  games: {
    entries(): Promise<Array<[string, Game]>>;
    get(key: string): Promise<Game | undefined>;
    put(key: string, value: Game): Promise<void>;
    del(key: string): Promise<void>;
  };
  /** Downloads keyed by game key (`shop:objectId`). */
  downloads?: MigrationKeyedStore;
  shopAssets?: MigrationKeyedStore;
  artworkSelections?: MigrationKeyedStore;
}

export interface ItchMigrationReport {
  migrated: number;
  merged: number;
  downloadsMoved: number;
  sideRecordsMoved: number;
  skipped: number;
  version: number;
}

const isLegacyItchGame = (game: Game): boolean =>
  game.shop === "custom" && ITCH_LEGACY_OBJECT_ID_PATTERN.test(game.objectId);

export const itchMigratedGameKey = (objectId: string): string =>
  `itch:${normalizeProviderObjectId("itch", objectId)}`;

export const legacyItchGameKey = (objectId: string): string =>
  `custom:${objectId}`;

const latestDate = (
  left: Date | null | undefined,
  right: Date | null | undefined
): Date | null => {
  if (!left) return right ?? null;
  if (!right) return left;
  return new Date(left) >= new Date(right) ? left : right;
};

const unionStrings = (
  left: string[] | undefined,
  right: string[] | undefined
): string[] | undefined => {
  const merged = new Set([...(left ?? []), ...(right ?? [])]);
  return merged.size > 0 ? Array.from(merged) : undefined;
};

const mergeCollectionPositions = (
  left: Record<string, number> | undefined,
  right: Record<string, number> | undefined
): Record<string, number> | undefined => {
  if (!left) return right;
  if (!right) return left;
  return { ...right, ...left };
};

/**
 * Merges a legacy record into an existing itch record. The canonical identity
 * is kept, user state is preserved from both sides, and nothing the user set is
 * replaced by a default.
 */
export const mergeLegacyItchGame = (target: Game, legacy: Game): Game => ({
  ...legacy,
  ...target,
  shop: "itch",
  objectId: normalizeProviderObjectId("itch", legacy.objectId),
  title: target.title || legacy.title,
  iconUrl: target.iconUrl ?? legacy.iconUrl,
  logoImageUrl: target.logoImageUrl ?? legacy.logoImageUrl,
  libraryHeroImageUrl: target.libraryHeroImageUrl ?? legacy.libraryHeroImageUrl,
  remoteId: target.remoteId ?? legacy.remoteId ?? null,
  isDeleted: target.isDeleted && legacy.isDeleted,
  playTimeInMilliseconds: Math.max(
    target.playTimeInMilliseconds ?? 0,
    legacy.playTimeInMilliseconds ?? 0
  ),
  lastTimePlayed: latestDate(target.lastTimePlayed, legacy.lastTimePlayed),
  addedToLibraryAt: latestDate(
    legacy.addedToLibraryAt,
    target.addedToLibraryAt
  ),
  favorite: target.favorite === true || legacy.favorite === true,
  collectionIds: unionStrings(target.collectionIds, legacy.collectionIds),
  collectionPositions: mergeCollectionPositions(
    target.collectionPositions,
    legacy.collectionPositions
  ),
  executablePath: target.executablePath ?? legacy.executablePath ?? null,
  executablePathUpdatedAt: latestDate(
    target.executablePathUpdatedAt,
    legacy.executablePathUpdatedAt
  ),
  launchOptions: target.launchOptions ?? legacy.launchOptions ?? null,
  customIconUrl: target.customIconUrl ?? legacy.customIconUrl,
  customLogoImageUrl: target.customLogoImageUrl ?? legacy.customLogoImageUrl,
  customHeroImageUrl: target.customHeroImageUrl ?? legacy.customHeroImageUrl,
  customCoverImageUrl: target.customCoverImageUrl ?? legacy.customCoverImageUrl,
});

const migrateKeyedRecord = async (
  store: MigrationKeyedStore | undefined,
  legacyKey: string,
  targetKey: string,
  objectId: string
): Promise<boolean> => {
  if (!store) return false;

  const legacy = await store.get(legacyKey);
  if (!legacy) return false;

  const target = await store.get(targetKey);
  if (!target) {
    await store.put(targetKey, {
      ...legacy,
      shop: "itch",
      objectId: normalizeProviderObjectId("itch", objectId),
    });
  }

  await store.del(legacyKey);
  return true;
};

export const migrateLegacyItchGames = async (
  stores: ItchMigrationStores
): Promise<ItchMigrationReport> => {
  const report: ItchMigrationReport = {
    migrated: 0,
    merged: 0,
    downloadsMoved: 0,
    sideRecordsMoved: 0,
    skipped: 0,
    version: ITCH_LEGACY_MIGRATION_VERSION,
  };

  const entries = await stores.games.entries();

  for (const [legacyKey, game] of entries) {
    if (!isLegacyItchGame(game)) continue;

    if (legacyKey !== legacyItchGameKey(game.objectId)) {
      // Unexpected storage key: never rewrite records we do not understand.
      report.skipped += 1;
      continue;
    }

    const objectId = normalizeProviderObjectId("itch", game.objectId);
    const targetKey = itchMigratedGameKey(game.objectId);
    const existingTarget = await stores.games.get(targetKey);

    await stores.games.put(
      targetKey,
      existingTarget
        ? mergeLegacyItchGame(existingTarget, game)
        : { ...game, shop: "itch", objectId }
    );

    if (
      await migrateKeyedRecord(stores.downloads, legacyKey, targetKey, objectId)
    )
      report.downloadsMoved += 1;
    if (
      await migrateKeyedRecord(
        stores.shopAssets,
        legacyKey,
        targetKey,
        objectId
      )
    )
      report.sideRecordsMoved += 1;
    if (
      await migrateKeyedRecord(
        stores.artworkSelections,
        legacyKey,
        targetKey,
        objectId
      )
    )
      report.sideRecordsMoved += 1;

    await stores.games.del(legacyKey);

    if (existingTarget) report.merged += 1;
    else report.migrated += 1;
  }

  return report;
};
