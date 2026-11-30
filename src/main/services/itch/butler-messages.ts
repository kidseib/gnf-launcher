/**
 * Pure mapping/validation for butlerd responses.
 *
 * Request shapes follow the butlerd specification:
 *  - `Fetch.ProfileOwnedKeys` → `{ items: DownloadKey[], nextCursor? }`
 *  - `Fetch.Caves` → `{ items: Cave[], nextCursor? }`, where
 *    `Cave.installInfo.installFolder` is the absolute install path.
 */

export interface ItchOwnedGame {
  id: number;
  title: string;
  coverUrl: string | null;
}

export interface ItchCaveInfo {
  /** Cave UUID, usable as a stable install record id. */
  caveId: string;
  gameId: number;
  /** Absolute path of the install folder. */
  installFolder: string;
  installedSizeInBytes: number | null;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const asPositiveSafeInteger = (value: unknown): number | null =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  Number.isSafeInteger(value)
    ? value
    : null;

const asNonEmptyString = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

export const mapOwnedKey = (payload: unknown): ItchOwnedGame | null => {
  const record = asRecord(payload);
  const game = asRecord(record?.game);
  if (!game) return null;

  const id = asPositiveSafeInteger(game.id);
  const title = asNonEmptyString(game.title);
  if (id === null || title === null) return null;

  const coverUrl =
    asNonEmptyString(game.coverUrl) ?? asNonEmptyString(game.cover_url);

  return { id, title, coverUrl };
};

export const mapOwnedKeysPage = (
  payload: unknown
): { items: ItchOwnedGame[]; nextCursor: string | null } => {
  const record = asRecord(payload);
  const rawItems = Array.isArray(record?.items) ? record.items : [];

  return {
    items: rawItems.flatMap((item) => {
      const mapped = mapOwnedKey(item);
      return mapped ? [mapped] : [];
    }),
    nextCursor: asNonEmptyString(record?.nextCursor),
  };
};

export const mapCave = (payload: unknown): ItchCaveInfo | null => {
  const record = asRecord(payload);
  const game = asRecord(record?.game);
  const installInfo = asRecord(record?.installInfo);

  const caveId = asNonEmptyString(record?.id);
  const gameId = asPositiveSafeInteger(game?.id);
  const installFolder = asNonEmptyString(installInfo?.installFolder);

  if (!caveId || gameId === null || !installFolder) return null;

  const installedSize = installInfo?.installedSize;

  return {
    caveId,
    gameId,
    installFolder,
    installedSizeInBytes:
      typeof installedSize === "number" &&
      Number.isFinite(installedSize) &&
      installedSize >= 0
        ? installedSize
        : null,
  };
};

export const mapCavesPage = (
  payload: unknown
): { items: ItchCaveInfo[]; nextCursor: string | null } => {
  const record = asRecord(payload);
  const rawItems = Array.isArray(record?.items) ? record.items : [];

  return {
    items: rawItems.flatMap((item) => {
      const mapped = mapCave(item);
      return mapped ? [mapped] : [];
    }),
    nextCursor: asNonEmptyString(record?.nextCursor),
  };
};

/** `CheckUpdate` returns an array of records carrying the affected cave id. */
export const mapUpdateCaveIds = (payload: unknown): string[] => {
  if (!Array.isArray(payload)) return [];

  return payload.flatMap((item) => {
    const record = asRecord(item);
    const caveId =
      asNonEmptyString(record?.caveId) ?? asNonEmptyString(record?.caveID);
    return caveId ? [caveId] : [];
  });
};
