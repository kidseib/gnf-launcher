import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import type { Game } from "@types";
import {
  indexRecompCatalogue,
  loadRecompCatalogue,
  resolveRecompArtwork,
} from "./recomplauncher-catalogue.js";
import {
  enrichRecompLauncherGames,
  fillRecompProviderMetadata,
} from "./recomplauncher-enrich.js";
import { toRecompLauncherProviderGames } from "./recomplauncher-library.js";

const APP = (id: string, cover: string | null = `/media/${id}-cover.jpg`) => ({
  id,
  name: `${id} recomp`,
  game: `${id} game`,
  version: "1.2.2",
  author: `${id} team`,
  blurb: `${id} blurb`,
  tags: ["Widescreen", "Mods"],
  icon: `/media/${id}-icon.png`,
  cover,
});

test("the catalogue indexes installed ids under the library object id", () => {
  const index = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
  const entry = index.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  assert.equal(
    entry.coverImageUrl,
    "https://recomplauncher.com/media/zelda64recomp-cover.jpg"
  );
  assert.equal(
    entry.iconUrl,
    "https://recomplauncher.com/media/zelda64recomp-icon.png"
  );
  assert.equal(entry.description, "zelda64recomp blurb");
  assert.deepEqual(entry.developers, ["zelda64recomp team"]);
  assert.deepEqual(entry.tags, ["Widescreen", "Mods"]);
});

test("artwork from another host or plain HTTP is refused", () => {
  assert.equal(resolveRecompArtwork("https://cdn.example.com/a.png"), null);
  assert.equal(resolveRecompArtwork("http://recomplauncher.com/a.png"), null);
  assert.equal(
    resolveRecompArtwork("/media/a.png"),
    "https://recomplauncher.com/media/a.png"
  );
});

test("malformed catalogue ids and payloads are skipped", () => {
  const index = indexRecompCatalogue({
    apps: [{ id: "../etc", cover: "/m/a.png" }, { id: 7 }, APP("ok")],
  });
  assert.deepEqual([...index.keys()], ["recomplauncher-ok"]);
  assert.equal(indexRecompCatalogue(null).size, 0);
  assert.equal(indexRecompCatalogue({ apps: "nope" }).size, 0);
});

test("a catalogue outage yields an empty index instead of failing", async () => {
  const empty = await loadRecompCatalogue(async () => {
    throw new Error("offline");
  });
  assert.equal(empty.size, 0);
});

test("an imported installed game carries the catalogue's art and metadata", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gnf-recomp-join-"));
  try {
    await fs.writeFile(path.join(root, "game.exe"), "");
    const catalogue = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
    const { games, skipped } = await toRecompLauncherProviderGames(
      {
        installed: {
          zelda64recomp: {
            id: "zelda64recomp",
            name: "Zelda",
            path: root,
            exe: "game.exe",
          },
        },
      },
      undefined,
      catalogue
    );
    assert.equal(skipped, 0);
    assert.equal(games.length, 1);
    const [game] = games;
    assert.equal(game.objectId, "recomplauncher-zelda64recomp");
    assert.equal(
      game.coverImageUrl,
      "https://recomplauncher.com/media/zelda64recomp-cover.jpg"
    );
    assert.equal(
      game.iconUrl,
      "https://recomplauncher.com/media/zelda64recomp-icon.png"
    );
    assert.equal(game.description, "zelda64recomp blurb");
    assert.deepEqual(game.developers, ["zelda64recomp team"]);
    assert.equal(game.executablePath, path.join(root, "game.exe"));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("a game missing from the catalogue still imports, with no invented art", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gnf-recomp-miss-"));
  try {
    await fs.writeFile(path.join(root, "game.exe"), "");
    const { games } = await toRecompLauncherProviderGames(
      {
        installed: {
          unknownport: {
            id: "unknownport",
            name: "Unknown",
            path: root,
            exe: "game.exe",
          },
        },
      },
      undefined,
      indexRecompCatalogue({ apps: [APP("zelda64recomp")] })
    );
    assert.equal(games.length, 1);
    assert.equal(games[0].coverImageUrl, undefined);
    assert.equal(games[0].iconUrl, undefined);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

const baseGame = (overrides: Partial<Game> = {}): Game =>
  ({
    shop: "custom",
    objectId: "recomplauncher-zelda64recomp",
    title: "Zelda",
    iconUrl: null,
    logoImageUrl: null,
    libraryHeroImageUrl: null,
    remoteId: null,
    isDeleted: false,
    playTimeInMilliseconds: 3_600_000,
    lastTimePlayed: null,
    addedToLibraryAt: new Date("2026-01-01T00:00:00Z"),
    favorite: true,
    executablePath: "C:/Games/zelda/zelda.exe",
    installFolderPath: "C:/Games/zelda",
    ...overrides,
  }) as Game;

const memoryStore = (entries: Array<[string, Game]>) => {
  const rows = [...entries];
  return {
    rows,
    store: {
      existingEntries: async () => rows as Array<[string, Game]>,
      put: async (key: string, game: Game) => {
        const index = rows.findIndex(([stored]) => stored === key);
        if (index >= 0) rows[index] = [key, game];
        else rows.push([key, game]);
      },
    },
  };
};

test("existing games gain cached art in place, keeping what the user owns", async () => {
  const catalogue = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
  const original = baseGame();
  const { rows, store } = memoryStore([
    ["custom:recomplauncher-zelda64recomp", original],
  ]);

  const result = await enrichRecompLauncherGames({
    games: [
      {
        shop: "custom",
        objectId: "recomplauncher-zelda64recomp",
        title: "Zelda",
      },
    ],
    catalogue,
    store,
  });

  assert.equal(result.enriched, 1);
  const [, updated] = rows[0];
  assert.equal(
    updated.libraryHeroImageUrl,
    "https://recomplauncher.com/media/zelda64recomp-cover.jpg"
  );
  assert.equal(
    updated.iconUrl,
    "https://recomplauncher.com/media/zelda64recomp-icon.png"
  );
  // Launch path, folder, favourite and playtime survive untouched.
  assert.equal(updated.executablePath, original.executablePath);
  assert.equal(updated.installFolderPath, original.installFolderPath);
  assert.equal(updated.favorite, true);
  assert.equal(updated.playTimeInMilliseconds, 3_600_000);
  assert.equal(updated.title, "Zelda");
});

test("art the user already has is never replaced", async () => {
  const catalogue = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
  // `logoImageUrl` is typed non-null but stored records can hold null, which
  // is the only field a catalogue icon may then fill.
  const owned = baseGame({
    libraryHeroImageUrl: "local://my-cover.png",
    iconUrl: "local://my-icon.png",
    logoImageUrl: "local://my-logo.png",
    description: "My own note",
    developers: ["Me"],
    tags: ["Mine"],
  });
  const { rows, store } = memoryStore([
    ["custom:recomplauncher-zelda64recomp", owned],
  ]);

  const result = await enrichRecompLauncherGames({
    games: [
      { shop: "custom", objectId: "recomplauncher-zelda64recomp", title: "Z" },
    ],
    catalogue,
    store,
  });

  assert.equal(result.enriched, 0);
  assert.equal(rows[0][1].libraryHeroImageUrl, "local://my-cover.png");
  assert.equal(rows[0][1].iconUrl, "local://my-icon.png");
  assert.equal(rows[0][1].logoImageUrl, "local://my-logo.png");
});

test("a record missing only its logo gains that one field", async () => {
  const catalogue = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
  const owned = baseGame({
    libraryHeroImageUrl: "local://my-cover.png",
    iconUrl: "local://my-icon.png",
    logoImageUrl: null,
  });
  const { rows, store } = memoryStore([
    ["custom:recomplauncher-zelda64recomp", owned],
  ]);

  const result = await enrichRecompLauncherGames({
    games: [
      { shop: "custom", objectId: "recomplauncher-zelda64recomp", title: "Z" },
    ],
    catalogue,
    store,
  });

  assert.equal(result.enriched, 1);
  // User artwork stays; only the empty logo is filled.
  assert.equal(rows[0][1].libraryHeroImageUrl, "local://my-cover.png");
  assert.equal(rows[0][1].iconUrl, "local://my-icon.png");
  assert.equal(
    rows[0][1].logoImageUrl,
    "https://recomplauncher.com/media/zelda64recomp-icon.png"
  );
});

test("a removed game and an unknown id are left alone", async () => {
  const catalogue = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
  const { rows, store } = memoryStore([
    ["custom:recomplauncher-zelda64recomp", baseGame({ isDeleted: true })],
    [
      "custom:recomplauncher-other",
      baseGame({ objectId: "recomplauncher-other" }),
    ],
  ]);

  const result = await enrichRecompLauncherGames({
    games: [
      { shop: "custom", objectId: "recomplauncher-zelda64recomp", title: "Z" },
      { shop: "custom", objectId: "recomplauncher-other", title: "O" },
    ],
    catalogue,
    store,
  });

  assert.equal(result.enriched, 0);
  assert.equal(rows[0][1].libraryHeroImageUrl, null);
  assert.equal(rows[1][1].libraryHeroImageUrl, null);
});

test("nothing is read or written when the catalogue is empty", async () => {
  let reads = 0;
  await enrichRecompLauncherGames({
    games: [
      { shop: "custom", objectId: "recomplauncher-zelda64recomp", title: "Z" },
    ],
    catalogue: new Map(),
    store: {
      existingEntries: async () => {
        reads += 1;
        return [];
      },
      put: async () => undefined,
    },
  });
  assert.equal(reads, 0);
});

test("SDK 3 namespaced Recomp records are enriched in place", async () => {
  const catalogue = indexRecompCatalogue({ apps: [APP("zelda64recomp")] });
  const original = baseGame({
    objectId:
      "gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-zelda64recomp",
  });
  const key = `custom:${original.objectId}`;
  const { rows, store } = memoryStore([[key, original]]);
  const result = await enrichRecompLauncherGames({
    games: [
      {
        shop: "custom",
        objectId: "recomplauncher-zelda64recomp",
        title: "Zelda",
      },
    ],
    catalogue,
    store,
  });
  assert.equal(result.enriched, 1);
  assert.equal(rows[0][0], key);
  assert.equal(rows[0][1].objectId, original.objectId);
  assert.equal(rows[0][1].executablePath, original.executablePath);
  assert.equal(
    rows[0][1].libraryHeroImageUrl,
    "https://recomplauncher.com/media/zelda64recomp-cover.jpg"
  );
  assert.equal(rows[0][1].description, "zelda64recomp blurb");
});

test("real PC catalogue project artwork and official media origin are supported", () => {
  const result = indexRecompCatalogue({
    apps: [
      {
        id: "shipwright",
        project_grid:
          "https://recompstore.com/media/pc-shipwright-grid-a380dc4c.jpg",
        project_icon:
          "https://recompstore.com/media/pc-shipwright-icon-842eaae7.png",
        about: {
          summary: "Original game summary",
          developer: "Original developer",
        },
      },
    ],
  }).get("recomplauncher-shipwright");
  assert.equal(
    result?.coverImageUrl,
    "https://recompstore.com/media/pc-shipwright-grid-a380dc4c.jpg"
  );
  assert.equal(
    result?.iconUrl,
    "https://recompstore.com/media/pc-shipwright-icon-842eaae7.png"
  );
  assert.equal(result?.description, "Original game summary");
  assert.equal(
    resolveRecompArtwork("https://recompstore.com:8443/media/a.png"),
    null
  );
  assert.equal(
    resolveRecompArtwork(
      "https://username:password@recompstore.com/media/a.png"
    ),
    null
  );
});

test("signed-provider imports that omit bridge metadata are filled before storage", () => {
  const objectId =
    "gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-zelda64recomp";
  const games = fillRecompProviderMetadata(
    [
      {
        shop: "custom",
        objectId,
        title: "Zelda",
        coverImageUrl: null,
        iconUrl: "https://example.test/mine.png",
        tags: [],
      },
    ],
    indexRecompCatalogue({ apps: [APP("zelda64recomp")] })
  );
  assert.equal(games[0].objectId, objectId);
  assert.equal(
    games[0].coverImageUrl,
    "https://recomplauncher.com/media/zelda64recomp-cover.jpg"
  );
  assert.equal(games[0].iconUrl, "https://example.test/mine.png");
  assert.equal(games[0].description, "zelda64recomp blurb");
  assert.deepEqual(games[0].tags, ["Widescreen", "Mods"]);
});

test("release date, publisher and all listed screenshots are indexed", () => {
  const index = indexRecompCatalogue({
    apps: [
      {
        ...APP("zelda64recomp"),
        released: "2025-08-27",
        released_at: "2025-08-27T00:58:35Z",
        publisher: "Example Publisher",
        screenshots: [
          "/media/zelda64recomp-1.jpg",
          "/media/zelda64recomp-2.jpg",
          "https://cdn.example.com/ignored.jpg",
        ],
      },
    ],
  });
  const entry = index.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  assert.equal(entry.releaseDate, "2025-08-27");
  assert.deepEqual(entry.publishers, ["Example Publisher"]);
  assert.deepEqual(entry.screenshots, [
    "https://recomplauncher.com/media/zelda64recomp-1.jpg",
    "https://recomplauncher.com/media/zelda64recomp-2.jpg",
  ]);
});
