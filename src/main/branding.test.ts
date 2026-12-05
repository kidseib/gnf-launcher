import assert from "node:assert/strict";
import test from "node:test";

import { BRAND } from "./branding.ts";
import { normalizePublisherRing } from "./services/plugins/plugin-publishers.ts";

test("embedded publisher ring keeps the original key and has one active rotation key", () => {
  const ring = normalizePublisherRing(BRAND.extensions.publishers);

  assert.deepEqual(
    ring.map(({ keyId, status }) => ({ keyId, status })),
    [
      { keyId: "gg.gamesnotfound.extensions", status: "legacy" },
      { keyId: "gg.gamesnotfound.extensions.2026", status: "active" },
    ]
  );
  assert.equal(ring[0]!.maxPackageVersion, "1.0.1");
  assert.match(
    ring[0]!.publicKeyPem,
    /MCowBQYDK2VwAyEAgYEh4IsoWMnYADI97DmU\+WfWHo6cysTktoYv6zneMMo=/
  );
  assert.match(
    ring[1]!.publicKeyPem,
    /MCowBQYDK2VwAyEAG\+N\+uNk2n89IR5Uk9TuYUgdtuekuyvLgmzMSwraf\+yk=/
  );
});
