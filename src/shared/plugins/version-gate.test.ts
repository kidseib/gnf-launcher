import assert from "node:assert/strict";
import test from "node:test";

import {
  compareGatedVersions,
  isWithinBounds,
  satisfiesMinBound,
} from "./version-gate.js";

test("a numeric release satisfies a beta minimum of the same line", () => {
  // The staged providers ask for 1.0.0-beta.7; 1.0.1 replaced that line.
  assert.equal(satisfiesMinBound("1.0.1", "1.0.0-beta.7"), true);
  assert.equal(isWithinBounds("1.0.1", { min: "1.0.0-beta.7" }), true);
});

test("an older core version still fails the bound", () => {
  assert.equal(satisfiesMinBound("1.0.0", "1.0.1"), false);
  assert.equal(isWithinBounds("1.0.0", { min: "1.0.1" }), false);
});

test("prerelease suffixes of a bound do not change the order", () => {
  assert.equal(compareGatedVersions("1.0.0-beta.7", "1.0.1"), -1);
  assert.equal(compareGatedVersions("1.0.1", "1.0.1-beta.1"), 0);
  assert.equal(compareGatedVersions("4.4.2-mi.13", "4.4.2"), 0);
});

test("an upper bound excludes later cores and keeps the same core", () => {
  assert.equal(isWithinBounds("1.1.0", { max: "1.0.1" }), false);
  assert.equal(isWithinBounds("1.0.1", { max: "1.0.1" }), true);
  assert.equal(
    isWithinBounds("4.4.2-mi.13", { min: "4.4.0", max: "4.5.0" }),
    true
  );
  assert.equal(isWithinBounds("4.3.9", { min: "4.4.0", max: "4.5.0" }), false);
});

test("an unparsable bound refuses instead of guessing", () => {
  assert.equal(isWithinBounds("1.0.1", { min: "nope" }), false);
  assert.equal(isWithinBounds("1.0.1", { max: "nope" }), false);
});

test("no bounds accept any version", () => {
  assert.equal(isWithinBounds("9.9.9", {}), true);
});
