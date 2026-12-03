import assert from "node:assert/strict";
import test from "node:test";

import { parsePluginManifest } from "../../../shared/plugins/manifest.ts";

const base = {
  schemaVersion: 1,
  id: "org.example.provider",
  name: "Example",
  version: "1.0.0",
  entry: "index.js",
};

test("parses provider actions and an explicit refresh interval", () => {
  const manifest = parsePluginManifest({
    ...base,
    sdkVersion: 2,
    permissions: [
      "library:import:itch",
      "provider:launch:itch",
      "provider:install:itch",
      "provider:uninstall:itch",
      "background:refresh",
      "integration:itch",
    ],
    providers: [
      {
        id: "org.example.provider.itch",
        name: "itch",
        shop: "itch",
        actions: ["launch", "install", "uninstall"],
        refreshIntervalMinutes: 360,
      },
    ],
  });

  assert.deepEqual(manifest.providers?.[0]?.actions, [
    "launch",
    "install",
    "uninstall",
  ]);
  assert.equal(manifest.providers?.[0]?.refreshIntervalMinutes, 360);
});

test("keeps SDK 1 packages installable", () => {
  const manifest = parsePluginManifest({
    ...base,
    sdkVersion: 1,
    permissions: ["library:import:custom"],
    providers: [
      {
        id: "org.example.provider.catalog",
        name: "Catalogue",
        shop: "custom",
      },
    ],
  });
  assert.equal(manifest.sdkVersion, 1);
});

test("rejects an action without its permission", () => {
  assert.throws(
    () =>
      parsePluginManifest({
        ...base,
        sdkVersion: 2,
        permissions: ["library:import:itch"],
        providers: [
          {
            id: "org.example.provider.itch",
            name: "itch",
            shop: "itch",
            actions: ["launch"],
          },
        ],
      }),
    /provider-action-permission/
  );
});

test("rejects background refresh without its permission", () => {
  assert.throws(
    () =>
      parsePluginManifest({
        ...base,
        sdkVersion: 2,
        permissions: ["library:import:itch"],
        providers: [
          {
            id: "org.example.provider.itch",
            name: "itch",
            shop: "itch",
            refreshIntervalMinutes: 60,
          },
        ],
      }),
    /provider-refresh-permission/
  );
});

test("rejects unknown or duplicate provider actions", () => {
  assert.throws(
    () =>
      parsePluginManifest({
        ...base,
        sdkVersion: 2,
        permissions: ["library:import:itch", "provider:launch:itch"],
        providers: [
          {
            id: "org.example.provider.itch",
            name: "itch",
            shop: "itch",
            actions: ["spawn"],
          },
        ],
      }),
    /provider-actions/
  );
  assert.throws(
    () =>
      parsePluginManifest({
        ...base,
        sdkVersion: 2,
        permissions: ["library:import:itch", "provider:launch:itch"],
        providers: [
          {
            id: "org.example.provider.itch",
            name: "itch",
            shop: "itch",
            actions: ["launch", "launch"],
          },
        ],
      }),
    /provider-actions/
  );
});
