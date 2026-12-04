import assert from "node:assert/strict";
import test from "node:test";

import { comparePluginVersions, parsePluginManifest } from "./manifest.js";
import { PLUGIN_SDK_VERSION } from "./types.js";

const manifest = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id: "org.example.provider",
  name: "Example Provider",
  version: "1.2.3",
  sdkVersion: PLUGIN_SDK_VERSION,
  entry: "index.js",
  permissions: ["library:import:custom", "network:https:example.com"],
  providers: [
    { id: "org.example.provider.catalog", name: "Example", shop: "custom" },
  ],
  ...overrides,
});

test("accepts a complete versioned provider manifest", () => {
  const parsed = parsePluginManifest(manifest());

  assert.equal(parsed.id, "org.example.provider");
  assert.deepEqual(parsed.permissions, [
    "library:import:custom",
    "network:https:example.com",
  ]);
  assert.equal(parsed.providers?.[0]?.shop, "custom");
});

test("rejects path traversal in the entry file", () => {
  assert.throws(
    () => parsePluginManifest(manifest({ entry: "../evil.js" })),
    /plugin\/manifest-invalid:entry/
  );
});

test("rejects a provider without its matching import permission", () => {
  assert.throws(
    () => parsePluginManifest(manifest({ permissions: ["library:read"] })),
    /plugin\/manifest-invalid:provider-permission/
  );
});

test("rejects wildcard network permissions", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({ permissions: ["library:import:custom", "network:https:*"] })
      ),
    /plugin\/manifest-invalid:permission/
  );
});

test("rejects unknown fields and incompatible SDK versions", () => {
  assert.throws(
    () => parsePluginManifest(manifest({ secret: true })),
    /plugin\/manifest-invalid:unknown-field/
  );
  assert.throws(
    () => parsePluginManifest(manifest({ sdkVersion: 99 })),
    /plugin\/manifest-incompatible-sdk/
  );
});

test("validates schema-driven plugin settings", () => {
  const parsed = parsePluginManifest(
    manifest({
      permissions: [
        "library:import:custom",
        "network:https:example.com",
        "ui:settings-panel",
      ],
      settings: [
        { key: "region", label: "Region", type: "text", default: "eu" },
        { key: "beta", label: "Beta catalog", type: "boolean" },
        {
          key: "mode",
          label: "Mode",
          type: "select",
          options: [
            { value: "safe", label: "Safe" },
            { value: "fast", label: "Fast" },
          ],
        },
      ],
    })
  );

  assert.equal(parsed.settings?.[0]?.default, "eu");
  assert.equal(parsed.settings?.[2]?.default, "safe");
});

test("rejects settings without the settings-panel permission", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({
          settings: [{ key: "region", label: "Region", type: "text" }],
        })
      ),
    /plugin\/manifest-invalid:setting-permission/
  );
});

test("rejects a select setting without usable options", () => {
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({
          permissions: [
            "library:import:custom",
            "network:https:example.com",
            "ui:settings-panel",
          ],
          settings: [{ key: "mode", label: "Mode", type: "select" }],
        })
      ),
    /plugin\/manifest-invalid:setting-options/
  );
});

test("gates legacy provider ids to SDK 3 custom providers", () => {
  const provider = {
    id: "org.example.provider.catalog",
    name: "Catalogue",
    shop: "custom",
    catalogue: true,
    legacyObjectIdPrefix: "example-",
  };
  assert.equal(
    parsePluginManifest(
      manifest({
        permissions: ["library:import:custom"],
        providers: [provider],
      })
    ).providers?.[0]?.legacyObjectIdPrefix,
    "example-"
  );
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({
          sdkVersion: 2,
          permissions: ["library:import:custom"],
          providers: [provider],
        })
      ),
    /provider-legacy-prefix/
  );
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({
          permissions: ["library:import:custom"],
          providers: [{ ...provider, legacyObjectIdPrefix: "../escape" }],
        })
      ),
    /provider-legacy-prefix/
  );
});

test("compares versions without accepting downgrades accidentally", () => {
  assert.equal(comparePluginVersions("1.2.3", "1.2.3"), 0);
  assert.equal(comparePluginVersions("1.3.0", "1.2.9"), 1);
  assert.equal(comparePluginVersions("1.2.3-beta.1", "1.2.2"), 1);
  assert.equal(comparePluginVersions("1.0.0", "2.0.0"), -1);
});

test("gates declarative catalogue credentials on SDK 3, custom providers and credential permission", () => {
  const provider = {
    id: "org.example.provider.catalog",
    name: "Owned catalogue",
    shop: "custom",
    catalogue: true,
    credential: { key: "session", label: "Account session" },
  };
  const options = {
    permissions: ["library:import:custom", "credentials:own"],
    providers: [provider],
  };

  assert.equal(
    parsePluginManifest(manifest(options)).providers?.[0]?.catalogue,
    true
  );
  assert.throws(
    () => parsePluginManifest(manifest({ ...options, sdkVersion: 2 })),
    /provider-account-capability/
  );
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({ ...options, permissions: ["library:import:custom"] })
      ),
    /provider-account-capability/
  );
  assert.throws(
    () =>
      parsePluginManifest(
        manifest({
          permissions: ["library:import:steam", "credentials:own"],
          providers: [{ ...provider, shop: "steam" }],
        })
      ),
    /provider-account-capability/
  );
});
