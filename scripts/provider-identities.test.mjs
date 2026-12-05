import assert from "node:assert/strict";
import test from "node:test";
import {
  assertProviderManifest,
  PROVIDER_IDENTITIES,
} from "./provider-identities.mjs";

const manifest = (id, version) => ({ id, version });

test("accepts every approved provider identity", () => {
  for (const [provider, expected] of Object.entries(PROVIDER_IDENTITIES)) {
    assert.deepEqual(
      assertProviderManifest(provider, manifest(expected.id, expected.version)),
      expected
    );
  }
});

test("rejects a source directory carrying another provider's manifest", () => {
  assert.throws(
    () =>
      assertProviderManifest(
        "sync-provider",
        manifest("gg.gamesnotfound.gog", "0.2.0")
      ),
    /does not match approved gg\.gamesnotfound\.sync/
  );
});

test("rejects an unreviewed provider version", () => {
  assert.throws(
    () =>
      assertProviderManifest(
        "sync-provider",
        manifest("gg.gamesnotfound.sync", "9.9.9")
      ),
    /does not match approved 1\.0\.0/
  );
});

test("rejects unknown providers and malformed versions", () => {
  assert.throws(
    () => assertProviderManifest("unknown-provider", manifest("x", "1.0.0")),
    /unknown provider/
  );
  assert.throws(
    () =>
      assertProviderManifest(
        "sync-provider",
        manifest("gg.gamesnotfound.sync", "not-a-version")
      ),
    /does not match approved/
  );
});
