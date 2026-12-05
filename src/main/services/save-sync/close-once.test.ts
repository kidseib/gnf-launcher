import assert from "node:assert/strict";
import test from "node:test";

import { SaveCloseOnceGate } from "./close-once.ts";

test("claims a close session once and allows a new session", () => {
  const gate = new SaveCloseOnceGate();
  assert.equal(gate.claim("steam:1:100"), true);
  assert.equal(gate.claim("steam:1:100"), false);
  assert.equal(gate.claim("steam:1:200"), true);
});

test("does not deduplicate calls without a session token", () => {
  const gate = new SaveCloseOnceGate();
  assert.equal(gate.claim(null), true);
  assert.equal(gate.claim(null), true);
});

test("forgets tokens after the retention window", () => {
  let now = 1_000;
  const gate = new SaveCloseOnceGate(5_000, () => now);
  assert.equal(gate.claim("steam:1:100"), true);
  now += 5_000;
  assert.equal(gate.claim("steam:1:100"), true);
});
