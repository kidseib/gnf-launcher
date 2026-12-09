import assert from "node:assert/strict";
import test from "node:test";

import type { Game } from "@types";
import {
  ProviderCancelledError,
  createProviderLibraryGame,
  importProviderGames,
  mergeProviderGame,
  normalizeProviderObjectId,
  planProviderImport,
  providerIdentityKey,
  storedGameIdentityKeys,
  throwIfProviderCancelled,
  type ProviderGame,
  type ProviderImportStore,
} from "./provider-contract.js";
import { createCloudLibraryProvider } from "./provider-adapters.js";
import type { ProviderProgress } from "./provider-contract.js";

const makeGame = (overrides: Partial<Game> = {}): Game => ({
  shop: "steam",
  objectId: "10",
  title: "Ten",
  iconUrl: null,
  logoImageUrl: null,
  libraryHeroImageUrl: null,
  remoteId: null,
  isDeleted: false,
  playTimeInMilliseconds: 0,
  lastTimePlayed: null,
  addedToLibraryAt: new Date("2024-01-01T00:00:00Z"),
  favorite: false,
  ...overrides,
});

const itchGame = (overrides: Partial<ProviderGame> = {}): ProviderGame => ({
  shop: "itch",
  objectId: "123",
  title: "Overland",
  ...overrides,
});

test("normalises legacy itch object ids to their canonical form", () => {
  assert.equal(normalizeProviderObjectId("itch", "123"), "123");
  assert.equal(normalizeProviderObjectId("itch", "itch-123"), "123");
  assert.equal(normalizeProviderObjectId("itch", " 123 "), "123");
  assert.equal(normalizeProviderObjectId("steam", "itch-123"), "itch-123");
  assert.equal(providerIdentityKey("itch", "itch-123"), "itch:123");
});

test("a legacy custom:itch record is reachable under its canonical identity", () => {
  const legacy = makeGame({ shop: "custom", objectId: "itch-123" });

  assert.deepEqual(storedGameIdentityKeys(legacy), [
    "custom:itch-123",
    "itch:123",
  ]);
  assert.deepEqual(storedGameIdentityKeys(makeGame()), ["steam:10"]);
});

test("an import merges with an existing game instead of duplicating it", () => {
  const existing = makeGame({
    shop: "itch",
    objectId: "123",
    title: "Old title",
    playTimeInMilliseconds: 5_000,
    favorite: true,
    isHiddenFromOthers: true,
    isConcealed: true,
    collectionIds: ["collection-a"],
  });

  const plan = planProviderImport(
    "itch",
    [["itch:123", existing]],
    [
      itchGame({
        title: "Overland",
        executablePath: "/games/overland/Overland.exe",
        installRecordId: "cave-1",
      }),
    ]
  );

  assert.equal(plan.stats.added, 0);
  assert.equal(plan.stats.updated, 1);
  assert.equal(plan.stats.skipped, 0);
  assert.equal(plan.actions[0]?.kind, "update");

  const action = plan.actions[0];
  assert.equal(action?.kind, "update");
  if (action?.kind !== "update") return;

  const merged = mergeProviderGame(action.existing, action.game);
  assert.equal(merged.title, "Overland");
  assert.equal(merged.executablePath, "/games/overland/Overland.exe");
  assert.equal(merged.playTimeInMilliseconds, 5_000);
  assert.equal(merged.favorite, true);
  assert.equal(merged.isHiddenFromOthers, true);
  assert.equal(merged.isConcealed, true);
  assert.deepEqual(merged.collectionIds, ["collection-a"]);
  assert.equal(merged.shop, "itch");
  assert.equal(merged.objectId, "123");
});

test("a re-sync adds missing cover art without replacing a chosen hero", () => {
  const incoming = (coverImageUrl: string): ProviderGame => ({
    shop: "custom",
    objectId: "1207659011",
    title: "The Witcher",
    coverImageUrl,
  });

  const withoutHero = mergeProviderGame(
    makeGame({ shop: "custom", objectId: "1207659011", favorite: true }),
    incoming("https://images.gog.com/witcher-cover.jpg")
  );
  assert.equal(
    withoutHero.libraryHeroImageUrl,
    "https://images.gog.com/witcher-cover.jpg"
  );
  assert.equal(withoutHero.favorite, true);

  const chosenHero = mergeProviderGame(
    makeGame({
      shop: "custom",
      objectId: "1207659011",
      libraryHeroImageUrl: "https://example.test/chosen-hero.jpg",
    }),
    incoming("https://images.gog.com/witcher-cover.jpg")
  );
  assert.equal(
    chosenHero.libraryHeroImageUrl,
    "https://example.test/chosen-hero.jpg"
  );
});

test("a legacy custom:itch record is adopted under the canonical key", async () => {
  const legacy = makeGame({
    shop: "custom",
    objectId: "itch-123",
    playTimeInMilliseconds: 4_000,
  });
  const store = new Map<string, Game>([["custom:itch-123", legacy]]);
  const deleted: string[] = [];

  const result = await importProviderGames({
    providerId: "itch",
    games: [itchGame({ executablePath: "/games/overland/Overland.exe" })],
    store: {
      existingEntries: async () => Array.from(store.entries()),
      put: async (key, game) => {
        store.set(key, game);
      },
      del: async (key) => {
        deleted.push(key);
        store.delete(key);
      },
    },
  });

  assert.equal(result.added, 0);
  assert.equal(result.updated, 1);
  assert.deepEqual(Array.from(store.keys()), ["itch:123"]);
  assert.deepEqual(deleted, ["custom:itch-123"]);
  assert.equal(store.get("itch:123")?.playTimeInMilliseconds, 4_000);
  assert.equal(store.get("itch:123")?.shop, "itch");
});

test("an SDK 3 custom provider adopts its pre-scope library record", async () => {
  const legacy = makeGame({
    shop: "custom",
    objectId: "recomplauncher-zelda64recomp",
    title: "Zelda 64: Recompiled",
    playTimeInMilliseconds: 9_000,
  });
  const store = new Map<string, Game>([
    ["custom:recomplauncher-zelda64recomp", legacy],
  ]);
  const deleted: string[] = [];

  const result = await importProviderGames({
    providerId: "recomplauncher",
    games: [
      {
        shop: "custom",
        objectId:
          "gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-zelda64recomp",
        legacyObjectId: "recomplauncher-zelda64recomp",
        title: "Zelda 64: Recompiled",
        executablePath: "/games/z64/zelda64recomp",
        installed: true,
      },
    ],
    store: {
      existingEntries: async () => Array.from(store.entries()),
      put: async (key, game) => {
        store.set(key, game);
      },
      del: async (key) => {
        deleted.push(key);
        store.delete(key);
      },
    },
  });

  assert.equal(result.added, 0);
  assert.equal(result.updated, 1);
  assert.deepEqual(Array.from(store.keys()), [
    "custom:gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-zelda64recomp",
  ]);
  assert.deepEqual(deleted, ["custom:recomplauncher-zelda64recomp"]);
  assert.equal(
    store.get(
      "custom:gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-zelda64recomp"
    )?.playTimeInMilliseconds,
    9_000
  );
});

test("a removed game is not resurrected by resync", () => {
  const removed = makeGame({
    shop: "itch",
    objectId: "123",
    title: "Overland",
    isDeleted: true,
  });
  const plan = planProviderImport(
    "itch",
    [["itch:123", removed]],
    [itchGame({ executablePath: "/games/overland/Overland.exe" })]
  );

  assert.equal(plan.stats.added, 0);
  assert.equal(plan.stats.updated, 0);
  assert.equal(plan.stats.skipped, 1);
  assert.equal(plan.actions.length, 0);
});

test("a resync without a cave clears the stale itch install", () => {
  const existing = makeGame({
    shop: "itch",
    objectId: "123",
    title: "Overland",
    executablePath: "/games/overland/Overland.exe",
    installFolderPath: "/games/overland",
    installedSizeInBytes: 2048,
    itchCaveId: "cave-123",
    itchUpdateAvailable: true,
    playTimeInMilliseconds: 5_000,
    favorite: true,
  });
  const merged = mergeProviderGame(existing, {
    shop: "itch",
    objectId: "123",
    title: "Overland",
  });

  assert.equal(merged.executablePath, null);
  assert.equal(merged.installFolderPath, null);
  assert.equal(merged.installedSizeInBytes, null);
  assert.equal(merged.itchCaveId, null);
  assert.equal(merged.itchUpdateAvailable, false);
  assert.equal(merged.playTimeInMilliseconds, 5_000);
  assert.equal(merged.favorite, true);
});

test("a manual executable on an uninstalled itch game survives resync", () => {
  const existing = makeGame({
    shop: "itch",
    objectId: "123",
    title: "Overland",
    executablePath: "/custom/overland/Overland.exe",
    installFolderPath: "/custom/overland",
    installedSizeInBytes: 4096,
    itchCaveId: null,
    playTimeInMilliseconds: 5_000,
  });
  const merged = mergeProviderGame(existing, {
    shop: "itch",
    objectId: "123",
    title: "Overland",
    installed: true,
  });

  assert.equal(merged.executablePath, "/custom/overland/Overland.exe");
  assert.equal(merged.installFolderPath, "/custom/overland");
  assert.equal(merged.installedSizeInBytes, 4096);
  assert.equal(merged.playTimeInMilliseconds, 5_000);
});

test("an explicit provider uninstall clears only provider-owned fields", () => {
  const existing = makeGame({
    shop: "itch",
    objectId: "123",
    executablePath: "/games/overland/Overland.exe",
    installFolderPath: "/games/overland",
    itchCaveId: "cave-1",
  });
  const merged = mergeProviderGame(existing, {
    shop: "itch",
    objectId: "123",
    title: "Overland",
    installed: false,
  });

  assert.equal(merged.executablePath, null);
  assert.equal(merged.installFolderPath, null);
  assert.equal(merged.itchCaveId, null);
});

test("an installed cave without a resolved executable is not launchable", () => {
  const existing = makeGame({
    shop: "itch",
    objectId: "123",
    executablePath: "/games/overland/Overland.exe",
    installFolderPath: "/games/overland",
    itchCaveId: "cave-old",
  });
  const merged = mergeProviderGame(existing, {
    shop: "itch",
    objectId: "123",
    title: "Overland",
    installRecordId: "cave-new",
    installFolder: "/games/elsewhere",
  });

  assert.equal(merged.executablePath, null);
  assert.equal(merged.installFolderPath, "/games/elsewhere");
  assert.equal(merged.itchCaveId, "cave-new");
});

test("merging provider data preserves a removed marker until the user adds it", () => {
  const removed = makeGame({ isDeleted: true });
  const merged = mergeProviderGame(removed, {
    shop: "itch",
    objectId: "123",
    title: "Overland",
  });

  assert.equal(merged.isDeleted, true);
});

test("a provider blurb fills an empty description and survives resync", () => {
  const created = createProviderLibraryGame({
    shop: "custom",
    objectId: "recomplauncher-zelda64recomp",
    title: "Zelda",
    description: "  A native port.  ",
  });
  assert.equal(created.description, "A native port.");

  // A later import without a blurb must not blank the stored one.
  const merged = mergeProviderGame(created, {
    shop: "custom",
    objectId: "recomplauncher-zelda64recomp",
    title: "Zelda",
  });
  assert.equal(merged.description, "A native port.");
});

test("duplicate provider rows collapse to the most informative one", () => {
  const plan = planProviderImport(
    "itch",
    [],
    [itchGame(), itchGame({ executablePath: "/games/overland/Overland.exe" })]
  );

  assert.equal(plan.stats.added, 1);
  assert.equal(plan.stats.duplicates, 1);
  assert.equal(plan.actions.length, 1);

  const action = plan.actions[0];
  assert.equal(action?.kind, "add");
  if (action?.kind !== "add") return;
  assert.equal(action.game.executablePath, "/games/overland/Overland.exe");
});

test("new provider games are added with defaults", () => {
  const game = createProviderLibraryGame(
    itchGame({ installRecordId: "cave-1" }),
    {
      now: new Date("2025-01-02T03:04:05Z"),
    }
  );

  assert.equal(game.shop, "itch");
  assert.equal(game.objectId, "123");
  assert.equal(game.isDeleted, false);
  assert.equal(game.playTimeInMilliseconds, 0);
  assert.equal(game.itchCaveId, "cave-1");
  assert.equal(
    game.addedToLibraryAt?.toISOString(),
    "2025-01-02T03:04:05.000Z"
  );
});

test("importing twice is idempotent and preserves local progress", async () => {
  const store = new Map<string, Game>();
  const memoryStore: ProviderImportStore = {
    existingEntries: async () => Array.from(store.entries()),
    put: async (key, game) => {
      store.set(key, game);
    },
    del: async (key) => {
      store.delete(key);
    },
  };

  const first = await importProviderGames({
    providerId: "itch",
    games: [itchGame({ executablePath: "/games/overland/Overland.exe" })],
    store: memoryStore,
    now: new Date("2025-01-01T00:00:00Z"),
  });

  assert.deepEqual(
    {
      added: first.added,
      updated: first.updated,
      skipped: first.skipped,
    },
    { added: 1, updated: 0, skipped: 0 }
  );

  const stored = store.get("itch:123");
  assert.ok(stored);
  store.set("itch:123", { ...stored, playTimeInMilliseconds: 90_000 });

  const second = await importProviderGames({
    providerId: "itch",
    games: [itchGame({ executablePath: "/games/overland/Overland.exe" })],
    store: memoryStore,
  });

  assert.deepEqual(
    {
      added: second.added,
      updated: second.updated,
      skipped: second.skipped,
    },
    { added: 0, updated: 1, skipped: 0 }
  );
  assert.equal(store.size, 1);
  assert.equal(store.get("itch:123")?.playTimeInMilliseconds, 90_000);
});

test("cancellation is cooperative and typed", () => {
  const controller = new AbortController();
  controller.abort();

  assert.throws(
    () => throwIfProviderCancelled("itch", controller.signal),
    ProviderCancelledError
  );
  assert.throws(
    () => throwIfProviderCancelled("itch", controller.signal),
    /provider-cancelled:itch/
  );
  assert.doesNotThrow(() => throwIfProviderCancelled("itch", undefined));
});

test("an existing library source is exposed through the contract unchanged", async () => {
  const source = [
    { shop: "steam" as const, objectId: "440", title: "Team Fortress 2" },
    {
      shop: "epic" as const,
      objectId: "abc",
      title: "Some Epic Game",
      iconUrl: "https://example.test/icon.png",
    },
  ];
  const progress: ProviderProgress[] = [];
  const provider = createCloudLibraryProvider({
    listGames: async () => source,
  });

  const games = await provider.enumerate({
    signal: new AbortController().signal,
    onProgress: (entry) => progress.push(entry),
  });

  assert.equal(provider.id, "cloud");
  assert.deepEqual(
    games.map((game) => [game.shop, game.objectId, game.title]),
    source.map((game) => [game.shop, game.objectId, game.title])
  );
  assert.equal(games[1]?.iconUrl, "https://example.test/icon.png");
  assert.deepEqual(
    progress.map((entry) => entry.phase),
    ["enumerating", "finalizing"]
  );
});

test("stopping a provider during the merge prevents subsequent writes", async () => {
  const controller = new AbortController();
  const written: string[] = [];
  await assert.rejects(
    importProviderGames({
      providerId: "recomp-test",
      games: [
        { shop: "custom", objectId: "recomp-1", title: "First" },
        { shop: "custom", objectId: "recomp-2", title: "Second" },
      ],
      signal: controller.signal,
      store: {
        existingEntries: async () => [],
        put: async (key) => {
          written.push(key);
          controller.abort();
        },
      },
    }),
    ProviderCancelledError
  );
  assert.deepEqual(written, ["custom:recomp-1"]);
});

test("provider metadata keeps description, release date, publisher and every screenshot", () => {
  const created = createProviderLibraryGame({
    shop: "custom",
    objectId: "custom-metadata",
    title: "Custom Metadata",
    description: "A full description.",
    developers: ["Studio"],
    publishers: ["Publisher"],
    tags: ["Action", "Roguelike"],
    releaseDate: "2024-03-01",
    screenshots: [
      "https://images.example/one.jpg",
      "https://images.example/two.jpg",
    ],
  });

  assert.equal(created.description, "A full description.");
  assert.equal(created.releaseDate, "2024-03-01");
  assert.deepEqual(created.developers, ["Studio"]);
  assert.deepEqual(created.publishers, ["Publisher"]);
  assert.deepEqual(created.tags, ["Action", "Roguelike"]);
  assert.deepEqual(created.screenshots, [
    "https://images.example/one.jpg",
    "https://images.example/two.jpg",
  ]);

  const merged = mergeProviderGame(makeGame(), {
    shop: "custom",
    objectId: "custom-metadata",
    title: "Custom Metadata",
    releaseDate: "2025-01-02",
    developers: ["New Studio"],
    publishers: ["New Publisher"],
    tags: ["Puzzle"],
    screenshots: ["https://images.example/three.jpg"],
  });

  assert.equal(merged.releaseDate, "2025-01-02");
  assert.deepEqual(merged.developers, ["New Studio"]);
  assert.deepEqual(merged.publishers, ["New Publisher"]);
  assert.deepEqual(merged.tags, ["Puzzle"]);
  assert.deepEqual(merged.screenshots, ["https://images.example/three.jpg"]);
});
