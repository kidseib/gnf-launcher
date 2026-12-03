import assert from "node:assert/strict";
import test from "node:test";

import {
  compareGnfVersions,
  compareProductVersions,
  isGnfPrerelease,
  isGnfVersion,
  isLegacyForkVersion,
  parseGnfVersion,
  parseLegacyForkVersion,
} from "./version-scheme.js";

test("parses the legacy fork version line", () => {
  assert.deepEqual(parseLegacyForkVersion("4.4.2-mi.19"), {
    line: "legacy-fork",
    major: 4,
    minor: 4,
    patch: 2,
    revision: 19,
    raw: "4.4.2-mi.19",
  });
  assert.equal(isLegacyForkVersion("4.4.2-mi.1"), true);
  assert.equal(isLegacyForkVersion("4.4.2"), false);
  assert.equal(isLegacyForkVersion("4.4.2-mi"), false);
  assert.equal(isLegacyForkVersion("4.4.2-mi.1-beta"), false);
  assert.equal(isLegacyForkVersion("v4.4.2-mi.1"), false);
});

test("parses GNF semantic versions and prereleases", () => {
  assert.deepEqual(parseGnfVersion("1.0.0-beta.1"), {
    line: "gnf",
    major: 1,
    minor: 0,
    patch: 0,
    prerelease: ["beta", "1"],
    raw: "1.0.0-beta.1",
  });
  assert.deepEqual(parseGnfVersion(" 2.3.4 ")?.prerelease, []);
  assert.equal(isGnfVersion("1.0.0"), true);
  assert.equal(isGnfVersion("1.0.0-beta.1"), true);
  assert.equal(isGnfPrerelease("1.0.0-beta.1"), true);
  assert.equal(isGnfPrerelease("1.0.0"), false);
});

test("never mistakes an upstream Hydra release for a GNF version", () => {
  assert.equal(isGnfVersion("4.4.2"), false);
  assert.equal(isGnfVersion("4.5.0"), false);
  assert.equal(isGnfVersion("5.0.0"), false);
  assert.equal(isGnfVersion("v1.0.0"), false);
  assert.equal(isGnfVersion("1.0"), false);
  assert.equal(isGnfVersion("1.0.0-beta..1"), false);
  assert.equal(isGnfVersion("1.0.0-01"), false);
  assert.equal(isGnfVersion(""), false);
});

test("orders GNF versions with SemVer precedence", () => {
  const order = (a: string, b: string) =>
    compareGnfVersions(parseGnfVersion(a)!, parseGnfVersion(b)!);

  assert.ok(order("1.0.0-alpha", "1.0.0-alpha.1") < 0);
  assert.ok(order("1.0.0-alpha.1", "1.0.0-alpha.beta") < 0);
  assert.ok(order("1.0.0-alpha.beta", "1.0.0-beta") < 0);
  assert.ok(order("1.0.0-beta", "1.0.0-beta.2") < 0);
  assert.ok(order("1.0.0-beta.2", "1.0.0-beta.11") < 0);
  assert.ok(order("1.0.0-beta.11", "1.0.0-rc.1") < 0);
  assert.ok(order("1.0.0-rc.1", "1.0.0") < 0);
  assert.equal(order("1.0.0-beta.1", "1.0.0-beta.1"), 0);
  assert.ok(order("0.9.9", "1.0.0-beta.1") < 0);
});

test("treats the GNF line as the successor of the legacy fork line", () => {
  assert.ok(compareProductVersions("1.0.0-beta.1", "4.4.2-mi.19")! > 0);
  assert.ok(compareProductVersions("4.4.2-mi.19", "1.0.0-beta.1")! < 0);
  assert.equal(compareProductVersions("4.4.2-mi.19", "4.4.2-mi.19"), 0);
  assert.ok(compareProductVersions("4.4.3-mi.1", "4.4.2-mi.19")! > 0);
});

test("refuses to order values outside the product lines", () => {
  assert.equal(compareProductVersions("4.4.2", "1.0.0-beta.1"), null);
  assert.equal(compareProductVersions("1.0.0-beta.1", "4.0.0"), null);
  assert.equal(compareProductVersions("nope", "1.0.0"), null);
});
