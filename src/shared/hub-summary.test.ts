import assert from "node:assert/strict";
import test from "node:test";

import { summarizeHub } from "./hub-summary.js";

test("an empty profile asks for setup without inventing state", () => {
  const summary = summarizeHub({
    libraryCount: 0,
    installedCount: 0,
    gog: { connected: false, username: null },
    itch: { connected: false, username: null },
    recomplauncher: null,
  });

  assert.equal(summary.games, 0);
  assert.equal(summary.installed, 0);
  assert.equal(summary.readyProviders, 0);
  assert.deepEqual(
    summary.chips.map((chip) => [chip.id, chip.state, chip.detail]),
    [
      ["gog", "missing", "Sign in"],
      ["itch", "missing", "Connect"],
      ["recomplauncher", "missing", "Unavailable"],
    ]
  );
});

test("a provider status that could not be read says Unavailable", () => {
  const summary = summarizeHub({
    libraryCount: 4,
    installedCount: 1,
    gog: null,
    itch: null,
    recomplauncher: null,
  });

  assert.deepEqual(
    summary.chips.map((chip) => chip.detail),
    ["Unavailable", "Unavailable", "Unavailable"]
  );
  assert.equal(summary.readyProviders, 0);
});

test("connected accounts and an installed app count as ready", () => {
  const summary = summarizeHub({
    libraryCount: 12,
    installedCount: 3,
    gog: { connected: true, username: "player-one" },
    itch: { connected: true, username: null },
    recomplauncher: { supported: true, installedVersion: "1.4.2" },
  });

  assert.equal(summary.games, 12);
  assert.equal(summary.installed, 3);
  assert.equal(summary.readyProviders, 3);
  assert.deepEqual(
    summary.chips.map((chip) => [chip.id, chip.state, chip.detail]),
    [
      ["gog", "connected", "player-one"],
      ["itch", "connected", "Connected"],
      ["recomplauncher", "connected", "v1.4.2"],
    ]
  );
});

test("an unsupported platform and a stopped account say so", () => {
  const summary = summarizeHub({
    libraryCount: 0,
    installedCount: 0,
    gog: { connected: false, username: "stale-name" },
    itch: { connected: true, username: "  " },
    recomplauncher: { supported: false, installedVersion: null },
  });

  assert.equal(summary.readyProviders, 1);
  assert.deepEqual(
    summary.chips.map((chip) => chip.detail),
    ["Sign in", "Connected", "Not supported here"]
  );
});

test("counts are sanitised so the card cannot show nonsense", () => {
  const summary = summarizeHub({
    libraryCount: Number.NaN,
    installedCount: -4,
    gog: null,
    itch: null,
    recomplauncher: null,
  });

  assert.equal(summary.games, 0);
  assert.equal(summary.installed, 0);
});
