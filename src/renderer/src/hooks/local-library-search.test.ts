import assert from "node:assert/strict";
import test from "node:test";
import type { LibraryGame, CatalogueSearchResult } from "@types";
import {
  matchLocalLibrary,
  localProviderCatalogueMatches,
} from "./local-library-search.js";

const objectId =
  "gg.gamesnotfound.recomplauncher_gg.gamesnotfound.recomplauncher.library_recomplauncher-shipwright";
const recomp = {
  id: `custom:${objectId}`,
  objectId,
  shop: "custom",
  title: "Ship of Harkinian",
  libraryHeroImageUrl: "https://recompstore.com/media/cover.jpg",
  iconUrl: "https://recompstore.com/media/icon.png",
} as LibraryGame;
const steam = {
  id: "steam:1",
  objectId: "1",
  shop: "steam",
  title: "Ship game",
} as LibraryGame;

test("global local matches find a namespaced imported Recomp game and preserve its actual ID", () => {
  assert.deepEqual(matchLocalLibrary([steam, recomp], "ship of", 3), [recomp]);
  const matches = localProviderCatalogueMatches([steam, recomp], "ship", []);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].objectId, objectId);
  assert.equal(matches[0].libraryImageUrl, recomp.libraryHeroImageUrl);
});

test("local catalogue excludes already returned remote identities, deleted entries and empty queries", () => {
  assert.deepEqual(
    localProviderCatalogueMatches([recomp], "ship", [
      recomp as unknown as CatalogueSearchResult,
    ]),
    []
  );
  assert.deepEqual(
    localProviderCatalogueMatches([{ ...recomp, isDeleted: true }], "ship", []),
    []
  );
  assert.deepEqual(localProviderCatalogueMatches([recomp], "", []), []);
});
