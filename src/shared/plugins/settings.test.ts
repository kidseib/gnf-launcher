import assert from "node:assert/strict";
import test from "node:test";

import { normalizePluginSettings, resolvePluginSettings } from "./settings.js";
import type { PluginSettingDefinition } from "./types.js";

const definitions: PluginSettingDefinition[] = [
  { key: "region", label: "Region", type: "text", default: "eu" },
  { key: "beta", label: "Beta", type: "boolean" },
  {
    key: "mode",
    label: "Mode",
    type: "select",
    options: [
      { value: "safe", label: "Safe" },
      { value: "fast", label: "Fast" },
    ],
  },
];

test("resolves defaults for missing or invalid stored values", () => {
  assert.deepEqual(resolvePluginSettings(definitions, undefined), {
    region: "eu",
    beta: false,
    mode: "safe",
  });
  assert.deepEqual(
    resolvePluginSettings(definitions, {
      region: 42,
      beta: true,
      mode: "unknown",
      extra: "discarded",
    }),
    { region: "eu", beta: true, mode: "safe" }
  );
});

test("normalizes a complete settings form", () => {
  assert.deepEqual(
    normalizePluginSettings(definitions, {
      region: "us",
      beta: true,
      mode: "fast",
    }),
    { region: "us", beta: true, mode: "fast" }
  );
});

test("rejects values that do not match their declared control", () => {
  for (const input of [
    { region: 1, beta: true, mode: "fast" },
    { region: "us", beta: "yes", mode: "fast" },
    { region: "us", beta: true, mode: "turbo" },
    null,
  ]) {
    assert.throws(
      () => normalizePluginSettings(definitions, input),
      /plugin\/setting/
    );
  }
});
