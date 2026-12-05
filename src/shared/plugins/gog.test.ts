import assert from "node:assert/strict";
import test from "node:test";

import {
  GOG_LIBRARY_PREFIX,
  GOG_PLUGIN_ID,
  GOG_PROVIDER_ID,
  gogProductIdFromLibraryKey,
} from "./gog.js";

test("the GOG library key is parsed back to a product id for Play", () => {
  assert.equal(GOG_LIBRARY_PREFIX, `${GOG_PLUGIN_ID}_${GOG_PROVIDER_ID}_`);
  assert.equal(
    gogProductIdFromLibraryKey(`${GOG_LIBRARY_PREFIX}1443370743`),
    "1443370743"
  );
  assert.equal(
    gogProductIdFromLibraryKey("hydra_itch_1443370743"),
    null,
    "another provider's key is never treated as GOG"
  );
  assert.equal(gogProductIdFromLibraryKey(`${GOG_LIBRARY_PREFIX}../x`), null);
  assert.equal(gogProductIdFromLibraryKey(GOG_LIBRARY_PREFIX), null);
});
