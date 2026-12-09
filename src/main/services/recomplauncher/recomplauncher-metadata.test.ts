import assert from "node:assert/strict";
import test from "node:test";

import type { Game } from "@types";
import {
  indexRecompCatalogue,
  mergeRecompCatalogueEntry,
  recompCatalogueKeyForObjectId,
  recompMetadataChanged,
} from "./recomplauncher-catalogue.js";

const baseGame = (overrides: Partial<Game> = {}): Game =>
  ({
    id: 1,
    objectId: "recomplauncher-zelda64recomp",
    title: "Zelda 64: Recompiled",
    shop: "custom",
    executablePath: "C:/RecompLauncher/Zelda64Recomp/Zelda64Recomp.exe",
    installFolderPath: "C:/RecompLauncher/Zelda64Recomp",
    favorite: true,
    playTimeInMilliseconds: 3_600_000,
    ...overrides,
  }) as Game;

const catalogue = indexRecompCatalogue({
  apps: [
    {
      id: "zelda64recomp",
      name: "Zelda 64: Recompiled",
      icon: "/media/pc-zelda64recomp-icon-9515132a.png",
      cover: "/media/pc-zelda64recomp-cover-3c1c37be.jpg",
      blurb: "Native Majora's Mask.",
      author: "Zelda64Recomp",
      tags: ["High FPS", "Widescreen"],
    },
  ],
});

test("an import without art or metadata is filled from the catalogue", () => {
  const entry = catalogue.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  const next = mergeRecompCatalogueEntry(baseGame(), entry);
  assert.equal(
    next.libraryHeroImageUrl,
    "https://recomplauncher.com/media/pc-zelda64recomp-cover-3c1c37be.jpg"
  );
  assert.equal(
    next.iconUrl,
    "https://recomplauncher.com/media/pc-zelda64recomp-icon-9515132a.png"
  );
  assert.equal(next.description, "Native Majora's Mask.");
  assert.deepEqual(next.developers, ["Zelda64Recomp"]);
  assert.deepEqual(next.tags, ["High FPS", "Widescreen"]);
  assert.equal(recompMetadataChanged(baseGame(), next), true);
});

test("paths, favourites and playtime are never touched", () => {
  const entry = catalogue.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  const game = baseGame();
  const next = mergeRecompCatalogueEntry(game, entry);
  assert.equal(next.executablePath, game.executablePath);
  assert.equal(next.installFolderPath, game.installFolderPath);
  assert.equal(next.favorite, true);
  assert.equal(next.playTimeInMilliseconds, 3_600_000);
  assert.equal(next.title, game.title);
});

test("art and metadata a user chose are kept over the catalogue", () => {
  const entry = catalogue.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  const game = baseGame({
    libraryHeroImageUrl: "https://example.test/mine.jpg",
    iconUrl: "https://example.test/icon.png",
    logoImageUrl: "https://example.test/logo.png",
    description: "My note",
    developers: ["Me"],
    tags: ["Mine"],
  });
  const next = mergeRecompCatalogueEntry(game, entry);
  assert.equal(next.libraryHeroImageUrl, "https://example.test/mine.jpg");
  assert.equal(next.iconUrl, "https://example.test/icon.png");
  assert.equal(next.description, "My note");
  assert.deepEqual(next.developers, ["Me"]);
  assert.deepEqual(next.tags, ["Mine"]);
  assert.equal(recompMetadataChanged(game, next), false);
});

test("only empty metadata fields are filled", () => {
  const entry = catalogue.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  const game = baseGame({
    iconUrl: "https://example.test/icon.png",
    logoImageUrl: "https://example.test/logo.png",
    libraryHeroImageUrl: "https://example.test/cover.jpg",
    description: "   ",
  });
  const next = mergeRecompCatalogueEntry(game, entry);
  assert.equal(next.description, "Native Majora's Mask.");
  assert.deepEqual(next.developers, ["Zelda64Recomp"]);
  assert.equal(next.libraryHeroImageUrl, game.libraryHeroImageUrl);
  assert.equal(next.logoImageUrl, game.logoImageUrl);
});

test("a second pass changes nothing", () => {
  const entry = catalogue.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  const once = mergeRecompCatalogueEntry(baseGame(), entry);
  const twice = mergeRecompCatalogueEntry(once, entry);
  assert.equal(recompMetadataChanged(once, twice), false);
});

test("only recomplauncher object ids map to a catalogue id", () => {
  assert.equal(
    recompCatalogueKeyForObjectId("recomplauncher-zelda64recomp"),
    "zelda64recomp"
  );
  assert.equal(
    recompCatalogueKeyForObjectId(
      "gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-zelda64recomp"
    ),
    "zelda64recomp"
  );
  assert.equal(
    recompCatalogueKeyForObjectId("unrelated_recomplauncher-zelda64recomp"),
    null
  );
  assert.equal(recompCatalogueKeyForObjectId("recomplauncher-"), null);
  assert.equal(recompCatalogueKeyForObjectId("steam-123"), null);
  assert.equal(recompCatalogueKeyForObjectId("custom-abc"), null);
});

test("an existing icon is kept while an empty logo is filled", () => {
  const next = mergeRecompCatalogueEntry(
    baseGame({ iconUrl: "https://example.test/icon.png" }),
    catalogue.get("recomplauncher-zelda64recomp")!
  );
  assert.equal(next.iconUrl, "https://example.test/icon.png");
  assert.equal(
    next.logoImageUrl,
    "https://recomplauncher.com/media/pc-zelda64recomp-icon-9515132a.png"
  );
});

test("a null logo is filled from the catalogue icon", () => {
  const next = mergeRecompCatalogueEntry(
    baseGame({ logoImageUrl: null as unknown as string }),
    catalogue.get("recomplauncher-zelda64recomp")!
  );
  assert.equal(
    next.logoImageUrl,
    "https://recomplauncher.com/media/pc-zelda64recomp-icon-9515132a.png"
  );
});
