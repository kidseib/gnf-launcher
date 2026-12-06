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

test("an import without art is filled from the catalogue", () => {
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

test("art a user chose is kept over the catalogue", () => {
  const entry = catalogue.get("recomplauncher-zelda64recomp");
  assert.ok(entry);
  const game = baseGame({
    libraryHeroImageUrl: "https://example.test/mine.jpg",
    iconUrl: "https://example.test/icon.png",
  });
  const next = mergeRecompCatalogueEntry(game, entry);
  assert.equal(next.libraryHeroImageUrl, "https://example.test/mine.jpg");
  assert.equal(next.iconUrl, "https://example.test/icon.png");
  assert.equal(recompMetadataChanged(game, next), false);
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
  assert.equal(recompCatalogueKeyForObjectId("recomplauncher-"), null);
  assert.equal(recompCatalogueKeyForObjectId("steam-123"), null);
  assert.equal(recompCatalogueKeyForObjectId("custom-abc"), null);
});

test("a chosen icon does not also gain a catalogue logo", () => {
  const next = mergeRecompCatalogueEntry(
    baseGame({ iconUrl: "https://example.test/icon.png" }),
    catalogue.get("recomplauncher-zelda64recomp")!
  );
  assert.equal(next.logoImageUrl, undefined);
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
