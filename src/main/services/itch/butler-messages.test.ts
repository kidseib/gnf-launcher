import assert from "node:assert/strict";
import test from "node:test";

import {
  mapCavesPage,
  mapOwnedKeysPage,
  mapUpdateCaveIds,
} from "./butler-messages.js";

test("maps a valid owned-keys page", () => {
  const page = mapOwnedKeysPage({
    items: [
      { game: { id: 12, title: " Overland ", coverUrl: "https://x/y.png" } },
      { game: { id: 13, title: "Celeste" } },
    ],
    nextCursor: "next",
  });

  assert.equal(page.nextCursor, "next");
  assert.deepEqual(page.items, [
    { id: 12, title: "Overland", coverUrl: "https://x/y.png" },
    { id: 13, title: "Celeste", coverUrl: null },
  ]);
});

test("drops malformed owned keys instead of inventing games", () => {
  const page = mapOwnedKeysPage({
    items: [
      { game: { id: 0, title: "Zero" } },
      { game: { id: 1.5, title: "Fraction" } },
      { game: { id: 2, title: "   " } },
      { game: { id: Number.MAX_SAFE_INTEGER + 2, title: "Unsafe" } },
      { game: null },
      null,
      { game: { id: 3, title: "Valid" } },
    ],
    nextCursor: 42,
  });

  assert.deepEqual(page.items, [{ id: 3, title: "Valid", coverUrl: null }]);
  assert.equal(page.nextCursor, null);
});

test("maps caves with their install folder and size", () => {
  const page = mapCavesPage({
    items: [
      {
        id: "cave-uuid",
        game: { id: 5 },
        installInfo: { installFolder: "/games/overland", installedSize: 2048 },
      },
      { id: "no-folder", game: { id: 6 }, installInfo: {} },
      { id: "no-game", installInfo: { installFolder: "/games/x" } },
    ],
  });

  assert.deepEqual(page.items, [
    {
      caveId: "cave-uuid",
      gameId: 5,
      installFolder: "/games/overland",
      installedSizeInBytes: 2048,
    },
  ]);
});

test("reads cave ids from update records defensively", () => {
  assert.deepEqual(
    mapUpdateCaveIds([{ caveId: "a" }, { caveID: "b" }, {}, null, "c"]),
    ["a", "b"]
  );
  assert.deepEqual(mapUpdateCaveIds({ updates: [] }), []);
  assert.deepEqual(mapUpdateCaveIds(undefined), []);
});
