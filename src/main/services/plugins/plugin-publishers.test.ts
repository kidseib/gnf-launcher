import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import {
  assertPublisherInstallAllowed,
  findOfficialPublisher,
  isTrustedOfficialPublisher,
  normalizePublisherRing,
  type PublisherKeyDefinition,
} from "./plugin-publishers.ts";

const key = () =>
  generateKeyPairSync("ed25519")
    .publicKey.export({ type: "spki", format: "pem" })
    .toString();

const definition = (
  keyId: string,
  status: PublisherKeyDefinition["status"],
  maxPackageVersion?: string
): PublisherKeyDefinition => ({
  keyId,
  publicKeyPem: key(),
  status,
  ...(maxPackageVersion ? { maxPackageVersion } : {}),
});

test("normalizes a ring and selects publishers by key id", () => {
  const definitions = [
    definition("gg.gamesnotfound.extensions", "legacy"),
    definition("gg.gamesnotfound.extensions.next", "active"),
  ];
  const ring = normalizePublisherRing(definitions);
  assert.equal(ring.length, 2);
  assert.equal(
    findOfficialPublisher(ring, definitions[1]!.keyId)?.status,
    "active"
  );
  assert.equal(findOfficialPublisher(ring, null), undefined);
});

test("rejects duplicate and malformed ring entries", () => {
  const duplicate = definition("gg.gamesnotfound.extensions", "active");
  assert.throws(
    () => normalizePublisherRing([duplicate, duplicate]),
    /plugin\/publisher-ring-invalid/
  );
  const sharedKey = key();
  assert.throws(
    () =>
      normalizePublisherRing([
        {
          keyId: "gg.gamesnotfound.one",
          publicKeyPem: sharedKey,
          status: "legacy",
        },
        {
          keyId: "gg.gamesnotfound.two",
          publicKeyPem: sharedKey,
          status: "active",
        },
      ]),
    /plugin\/publisher-ring-invalid/
  );
  assert.throws(
    () =>
      normalizePublisherRing([
        { ...duplicate, maxPackageVersion: "not-a-version" },
      ]),
    /plugin\/publisher-ring-invalid/
  );
  assert.throws(
    () =>
      normalizePublisherRing([
        definition("gg.gamesnotfound.one", "active"),
        definition("gg.gamesnotfound.two", "active"),
      ]),
    /plugin\/publisher-ring-invalid/
  );
});

test("allows bounded legacy first installs but refuses retired keys", () => {
  const legacy = definition("gg.gamesnotfound.extensions", "legacy", "1.0.1");
  const active = definition("gg.gamesnotfound.extensions.next", "active");
  const ring = normalizePublisherRing([legacy, active]);
  assert.doesNotThrow(() =>
    assertPublisherInstallAllowed({
      ring,
      publisherKeyId: legacy.keyId,
      version: "1.0.1",
      existing: null,
    })
  );
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ring,
        publisherKeyId: legacy.keyId,
        version: "1.0.2",
        existing: null,
      }),
    /plugin\/publisher-version-cutoff/
  );
  const retired = definition("gg.gamesnotfound.extensions.old", "retired");
  const retiredRing = normalizePublisherRing([retired, active]);
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ring: retiredRing,
        publisherKeyId: retired.keyId,
        version: "1.0.0",
        existing: null,
      }),
    /plugin\/publisher-not-active/
  );
  const uncapped = definition("gg.gamesnotfound.extensions.uncapped", "legacy");
  const uncappedRing = normalizePublisherRing([uncapped, active]);
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ring: uncappedRing,
        publisherKeyId: uncapped.keyId,
        version: "1.0.0",
        existing: null,
      }),
    /plugin\/publisher-not-active/
  );
});

test("allows a forward move from a legacy key to the active key", () => {
  const oldKey = definition("gg.gamesnotfound.extensions", "legacy");
  const newKey = definition("gg.gamesnotfound.extensions.next", "active");
  const ring = normalizePublisherRing([oldKey, newKey]);
  assert.doesNotThrow(() =>
    assertPublisherInstallAllowed({
      ring,
      publisherKeyId: newKey.keyId,
      version: "1.1.0",
      existing: { publisherKeyId: oldKey.keyId, version: "1.0.0" },
    })
  );
});

test("refuses a reverse key move, downgrade and a non-active new key", () => {
  const oldKey = definition("gg.gamesnotfound.extensions", "legacy");
  const newKey = definition("gg.gamesnotfound.extensions.next", "active");
  const ring = normalizePublisherRing([oldKey, newKey]);
  const base = {
    ring,
    publisherKeyId: oldKey.keyId,
    version: "1.1.0",
    existing: { publisherKeyId: newKey.keyId, version: "1.0.0" },
  };
  assert.throws(
    () => assertPublisherInstallAllowed(base),
    /plugin\/publisher-transition-not-allowed/
  );
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ...base,
        publisherKeyId: newKey.keyId,
        version: "1.0.0",
        existing: { publisherKeyId: oldKey.keyId, version: "1.0.0" },
      }),
    /plugin\/publisher-transition-not-newer/
  );
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ...base,
        publisherKeyId: oldKey.keyId,
        existing: { publisherKeyId: newKey.keyId, version: "1.0.0" },
      }),
    /plugin\/publisher-transition-not-allowed/
  );
});

test("refuses publisher-key mismatches and version cutoffs", () => {
  const legacy = definition("gg.gamesnotfound.extensions", "retired", "1.4.9");
  const other = definition("gg.gamesnotfound.extensions.other", "active");
  const ring = normalizePublisherRing([legacy, other]);
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ring,
        publisherKeyId: legacy.keyId,
        version: "1.5.0",
        existing: null,
      }),
    /plugin\/publisher-version-cutoff/
  );
  assert.throws(
    () =>
      assertPublisherInstallAllowed({
        ring,
        publisherKeyId: "org.unknown",
        version: "1.0.0",
        existing: { publisherKeyId: legacy.keyId, version: "1.0.0" },
      }),
    /plugin\/publisher-mismatch/
  );
});

test("requires the trusted key file to contain the ring key", () => {
  const entry = definition("gg.gamesnotfound.extensions", "active");
  const ring = normalizePublisherRing([entry]);
  const trusted = { [entry.keyId]: ring[0]!.publicKeyPem };
  assert.equal(isTrustedOfficialPublisher(ring, trusted, entry.keyId), true);
  assert.equal(
    isTrustedOfficialPublisher(
      ring,
      { ...trusted, [entry.keyId]: key() },
      entry.keyId
    ),
    false
  );
});
