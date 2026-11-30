import assert from "node:assert/strict";
import test from "node:test";

import type { Game } from "@types";
import {
  ITCH_LEGACY_MIGRATION_VERSION,
  migrateLegacyItchGames,
  type ItchMigrationStores,
} from "./itch-legacy-migration.js";

const makeGame = (overrides: Partial<Game> = {}): Game => ({
  shop: "custom",
  objectId: "itch-42",
  title: "Overland",
  iconUrl: null,
  logoImageUrl: null,
  libraryHeroImageUrl: null,
  remoteId: null,
  isDeleted: false,
  playTimeInMilliseconds: 0,
  lastTimePlayed: null,
  addedToLibraryAt: new Date("2024-05-01T00:00:00Z"),
  favorite: false,
  ...overrides,
});

const memoryGameStore = (entries: Array<[string, Game]>) => {
  const map = new Map(entries);
  let writes = 0;

  return {
    map,
    writeCount: () => writes,
    stores: {
      games: {
        entries: async () => Array.from(map.entries()),
        get: async (key: string) => map.get(key),
        put: async (key: string, game: Game) => {
          writes += 1;
          map.set(key, game);
        },
        del: async (key: string) => {
          writes += 1;
          map.delete(key);
        },
      },
    } satisfies Partial<ItchMigrationStores>,
  };
};

const memoryKeyedStore = <T extends { shop: string; objectId: string }>(
  entries: Array<[string, T]>
) => {
  const map = new Map(entries);
  let writes = 0;

  return {
    map,
    writeCount: () => writes,
    store: {
      get: async (key: string) => map.get(key),
      put: async (key: string, value: T) => {
        writes += 1;
        map.set(key, value);
      },
      del: async (key: string) => {
        writes += 1;
        map.delete(key);
      },
    },
  };
};

test("converts a legacy itch record without losing user data", async () => {
  const legacy = makeGame({
    playTimeInMilliseconds: 90_000,
    favorite: true,
    lastTimePlayed: new Date("2024-06-01T00:00:00Z"),
    executablePath: "/games/overland/Overland.exe",
  });
  const steam = makeGame({
    shop: "steam",
    objectId: "440",
    title: "Team Fortress 2",
  });
  const custom = makeGame({ objectId: "custom-thing", title: "Local game" });

  const games = memoryGameStore([
    ["custom:itch-42", legacy],
    ["steam:440", steam],
    ["custom:custom-thing", custom],
  ]);
  const downloads = memoryKeyedStore([
    [
      "custom:itch-42",
      { shop: "custom", objectId: "itch-42", downloadPath: "/tmp" },
    ],
    ["steam:440", { shop: "steam", objectId: "440", downloadPath: "/tmp" }],
  ]);

  const report = await migrateLegacyItchGames({
    ...games.stores,
    downloads: downloads.store,
  });

  assert.equal(report.version, ITCH_LEGACY_MIGRATION_VERSION);
  assert.equal(report.migrated, 1);
  assert.equal(report.downloadsMoved, 1);
  assert.equal(report.skipped, 0);

  assert.equal(games.map.has("custom:itch-42"), false);
  const migrated = games.map.get("itch:42");
  assert.ok(migrated);
  assert.equal(migrated.shop, "itch");
  assert.equal(migrated.objectId, "42");
  assert.equal(migrated.title, "Overland");
  assert.equal(migrated.playTimeInMilliseconds, 90_000);
  assert.equal(migrated.favorite, true);
  assert.equal(migrated.executablePath, "/games/overland/Overland.exe");

  // Non-itch records are untouched.
  assert.deepEqual(games.map.get("steam:440"), steam);
  assert.deepEqual(games.map.get("custom:custom-thing"), custom);

  const movedDownload = downloads.map.get("itch:42");
  assert.ok(movedDownload);
  assert.equal(movedDownload.shop, "itch");
  assert.equal(movedDownload.objectId, "42");
  assert.equal(downloads.map.has("custom:itch-42"), false);

  // Re-running changes nothing at all: same records, zero writes.
  const snapshot = new Map(games.map);
  const writesBefore = games.writeCount();
  const downloadsBefore = new Map(downloads.map);
  const second = await migrateLegacyItchGames({
    ...games.stores,
    downloads: downloads.store,
  });

  assert.deepEqual(
    {
      migrated: second.migrated,
      merged: second.merged,
      downloadsMoved: second.downloadsMoved,
      sideRecordsMoved: second.sideRecordsMoved,
      skipped: second.skipped,
    },
    {
      migrated: 0,
      merged: 0,
      downloadsMoved: 0,
      sideRecordsMoved: 0,
      skipped: 0,
    }
  );
  assert.equal(games.writeCount(), writesBefore);
  assert.deepEqual(new Map(games.map), snapshot);
  assert.deepEqual(new Map(downloads.map), downloadsBefore);
});

test("merges into an existing itch record, keeping maximum playtime and collections", async () => {
  const existing = makeGame({
    shop: "itch",
    objectId: "42",
    title: "",
    playTimeInMilliseconds: 120_000,
    collectionIds: ["favourites"],
    favorite: false,
  });
  const legacy = makeGame({
    playTimeInMilliseconds: 90_000,
    favorite: true,
    collectionIds: ["indie"],
    lastTimePlayed: new Date("2024-07-01T00:00:00Z"),
  });

  const games = memoryGameStore([
    ["itch:42", existing],
    ["custom:itch-42", legacy],
  ]);

  const report = await migrateLegacyItchGames({ ...games.stores });

  assert.equal(report.merged, 1);
  assert.equal(report.migrated, 0);

  const merged = games.map.get("itch:42");
  assert.ok(merged);
  assert.equal(merged.playTimeInMilliseconds, 120_000);
  assert.equal(merged.favorite, true);
  assert.equal(merged.title, "Overland");
  assert.deepEqual(merged.collectionIds?.sort(), ["favourites", "indie"]);
  assert.equal(merged.isDeleted, false);
  assert.equal(games.map.has("custom:itch-42"), false);
});

test("deleted legacy records stay deleted and move to the canonical key", async () => {
  const games = memoryGameStore([
    ["custom:itch-9", makeGame({ objectId: "itch-9", isDeleted: true })],
  ]);

  await migrateLegacyItchGames({ ...games.stores });

  assert.equal(games.map.get("itch:9")?.isDeleted, true);
  assert.equal(games.map.has("custom:itch-9"), false);
});

test("a record stored under an unexpected key is skipped, not rewritten", async () => {
  const games = memoryGameStore([
    ["weird-key", makeGame({ objectId: "itch-77" })],
  ]);

  const report = await migrateLegacyItchGames({ ...games.stores });

  assert.equal(report.skipped, 1);
  assert.equal(report.migrated, 0);
  assert.equal(games.map.has("weird-key"), true);
});
