import assert from "node:assert/strict";
import { describe, it } from "node:test";

// @ts-ignore The Node ESM test runner requires the source extension.
import {
  resolveLibraryIsDeleted,
  resolveMissingSteamImport,
  resolveLibrarySource,
} from "./resolve-library-source.ts";

describe("resolveLibrarySource", () => {
  it("never downgrades hydra to steam", () => {
    assert.equal(resolveLibrarySource("hydra", "steam"), "hydra");
    assert.equal(resolveLibrarySource("steam", "hydra"), "hydra");
    assert.equal(resolveLibrarySource("hydra", "hydra"), "hydra");
  });

  it("stamps steam when neither side is hydra", () => {
    assert.equal(resolveLibrarySource("steam", "steam"), "steam");
    assert.equal(resolveLibrarySource(undefined, "steam"), "steam");
    assert.equal(resolveLibrarySource("steam", undefined), "steam");
  });

  it("defaults to hydra when provenance is missing", () => {
    assert.equal(resolveLibrarySource(undefined, undefined), "hydra");
    assert.equal(resolveLibrarySource(null, null), "hydra");
  });
});

describe("resolveLibraryIsDeleted", () => {
  it("keeps a local removal tombstone through every provider resync", () => {
    assert.equal(resolveLibraryIsDeleted(true), true);
    assert.equal(resolveLibraryIsDeleted(false), false);
  });
});

describe("resolveMissingSteamImport", () => {
  it("hides an imported Steam game missing from a successful remote merge", () => {
    assert.deepEqual(
      resolveMissingSteamImport(
        { shop: "steam", hasActiveSteamImport: true },
        false
      ),
      { hasActiveSteamImport: false, isDeleted: true }
    );
  });

  it("keeps games still present remotely", () => {
    assert.equal(
      resolveMissingSteamImport(
        { shop: "steam", hasActiveSteamImport: true },
        true
      ),
      null
    );
  });

  it("does not hide unrelated local games", () => {
    assert.equal(
      resolveMissingSteamImport(
        { shop: "steam", hasActiveSteamImport: false },
        false
      ),
      null
    );
    assert.equal(
      resolveMissingSteamImport(
        { shop: "gog", hasActiveSteamImport: true },
        false
      ),
      null
    );
  });
});
