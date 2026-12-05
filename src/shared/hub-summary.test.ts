import assert from "node:assert/strict";
import test from "node:test";

import { summarizeHub } from "./hub-summary.js";

test("a loading strip stays loading until every provider answers", () => {
  const summary = summarizeHub({
    libraryCount: 0,
    installedCount: 0,
    gog: undefined,
    itch: undefined,
    recomplauncher: undefined,
  });

  assert.equal(summary.checking, true);
  assert.equal(summary.readyProviders, 0);
  assert.deepEqual(
    summary.chips.map((chip) => [chip.state, chip.detail.kind]),
    [
      ["loading", "loading"],
      ["loading", "loading"],
      ["loading", "loading"],
    ]
  );
});

test("a signed-out profile asks for setup without inventing state", () => {
  const summary = summarizeHub({
    libraryCount: 0,
    installedCount: 0,
    gog: { connected: false, username: null },
    itch: { connected: false, username: null },
    recomplauncher: null,
  });

  assert.equal(summary.checking, false);
  assert.equal(summary.games, 0);
  assert.equal(summary.installed, 0);
  assert.equal(summary.readyProviders, 0);
  assert.deepEqual(
    summary.chips.map((chip) => [chip.state, chip.detail.kind]),
    [
      ["missing", "signed_out"],
      ["missing", "signed_out"],
      ["unavailable", "unavailable"],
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
    summary.chips.map((chip) => chip.detail.kind),
    ["unavailable", "unavailable", "unavailable"]
  );
  assert.equal(summary.readyProviders, 0);
  assert.equal(summary.checking, false);
});

test("an external RecompLauncher copy reads as installed, not missing", () => {
  const summary = summarizeHub({
    libraryCount: 2,
    installedCount: 0,
    gog: { connected: false, username: null },
    itch: { connected: false, username: null },
    recomplauncher: { supported: true, installedVersion: null, external: true },
  });

  assert.deepEqual(summary.chips[2], {
    id: "recomplauncher",
    label: "RecompLauncher",
    detail: { kind: "external" },
    state: "connected",
  });
  assert.equal(summary.readyProviders, 1);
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
  assert.equal(summary.checking, false);
  assert.deepEqual(
    summary.chips.map((chip) => [chip.state, chip.detail]),
    [
      ["connected", { kind: "username", value: "player-one" }],
      ["connected", { kind: "connected" }],
      ["connected", { kind: "version", value: "1.4.2" }],
    ]
  );
});

test("an unsupported platform says so even with an old install on disk", () => {
  const summary = summarizeHub({
    libraryCount: 0,
    installedCount: 0,
    gog: { connected: false, username: "stale-name" },
    itch: { connected: true, username: "  " },
    recomplauncher: { supported: false, installedVersion: "0.90.0-beta.70" },
  });

  assert.equal(summary.readyProviders, 1);
  assert.deepEqual(summary.chips[2].detail, { kind: "not_supported" });
  assert.deepEqual(summary.chips[1].detail, { kind: "connected" });
});
