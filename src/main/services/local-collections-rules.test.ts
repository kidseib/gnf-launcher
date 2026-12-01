import assert from "node:assert/strict";
import test from "node:test";

import {
  assertUniqueCollectionName,
  normalizeCollectionName,
} from "./local-collections-rules.ts";

test("normalizes collection names but preserves their display case", () => {
  assert.equal(normalizeCollectionName("  RPG favourites  "), "RPG favourites");
  assert.throws(() => normalizeCollectionName("   "), /name-required/);
  assert.throws(() => normalizeCollectionName("x".repeat(101)), /too-long/);
});

test("rejects duplicate names case-insensitively except for the edited one", () => {
  const collections = [
    { id: "local-1", name: "RPG" },
    { id: "local-2", name: "Co-op" },
  ];
  assert.throws(
    () => assertUniqueCollectionName(collections, " rpg "),
    /already-in-use/
  );
  assert.doesNotThrow(() =>
    assertUniqueCollectionName(collections, "RPG", "local-1")
  );
  assert.doesNotThrow(() => assertUniqueCollectionName(collections, "RPG 2"));
});
