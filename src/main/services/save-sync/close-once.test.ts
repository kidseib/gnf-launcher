import assert from "node:assert/strict";
import test from "node:test";

import { SaveCloseOnceGate } from "./close-once.ts";

test("claims a close session once and allows a new session", () => {
  const gate = new SaveCloseOnceGate();
  assert.equal(gate.claim("steam:1:100", "steam:1"), true);
  assert.equal(gate.claim("steam:1:100", "steam:1"), false);
  assert.equal(gate.claim("steam:1:200", "steam:1"), false);
});

test("allows a new session after the watcher overlap window", () => {
  let now = 1_000;
  const gate = new SaveCloseOnceGate(10 * 60_000, 5_000, () => now);
  assert.equal(gate.claim("steam:1:100", "steam:1"), true);
  gate.release("steam:1");
  now += 5_000;
  assert.equal(gate.claim("steam:1:200", "steam:1"), true);
});

test("does not deduplicate calls without a session token", () => {
  const gate = new SaveCloseOnceGate();
  assert.equal(gate.claim(null), true);
  assert.equal(gate.claim(null), true);
});

test("forgets tokens after the retention window", () => {
  let now = 1_000;
  const gate = new SaveCloseOnceGate(5_000, 0, () => now);
  assert.equal(gate.claim("steam:1:100", "steam:1"), true);
  gate.release("steam:1");
  now += 5_000;
  assert.equal(gate.claim("steam:1:100", "steam:1"), true);
});

test("does not overlap a close hook that is still running", () => {
  let now = 1_000;
  const gate = new SaveCloseOnceGate(10 * 60_000, 5_000, () => now);
  assert.equal(gate.claim("emulator:1", "steam:1"), true);
  now += 20_000;
  assert.equal(gate.claim("process:1", "steam:1"), false);
  gate.release("steam:1");
  assert.equal(gate.claim("process:1", "steam:1"), true);
});
