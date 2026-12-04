import assert from "node:assert/strict";
import test from "node:test";

import {
  getShopIntegrationOwnership,
  listPluginIntegrationProviders,
} from "./integrations.js";
import type { InstalledPlugin, PluginManifest } from "./types.js";

const manifest = (
  id: string,
  name: string,
  providers: PluginManifest["providers"] = []
): PluginManifest => ({
  schemaVersion: 1,
  id,
  name,
  version: "1.0.0",
  sdkVersion: 2,
  entry: "index.js",
  permissions: [],
  providers,
});

const plugin = (
  id: string,
  name: string,
  enabled: boolean,
  providers: PluginManifest["providers"] = [],
  activeProviders: string[] = []
): InstalledPlugin => ({
  manifest: manifest(id, name, providers),
  enabled,
  trust: "verified",
  digest: "digest",
  installedAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  directory: `/plugins/${id}`,
  error: null,
  canRollback: false,
  activeProviders,
});

const itch = (enabled: boolean, activeProviders: string[] = []) =>
  plugin(
    "org.hydra.itch",
    "itch.io library",
    enabled,
    [
      {
        id: "org.hydra.itch.provider",
        name: "itch.io",
        shop: "itch",
        actions: ["launch", "install"],
        refreshIntervalMinutes: 360,
      },
    ],
    activeProviders
  );

test("a store with no plugin keeps the upstream native integration", () => {
  assert.equal(getShopIntegrationOwnership([], "itch"), "native");
  assert.equal(
    getShopIntegrationOwnership(
      [plugin("org.example", "Example", true)],
      "itch"
    ),
    "native"
  );
});

test("an enabled plugin owns its declared store", () => {
  assert.equal(
    getShopIntegrationOwnership(
      [itch(true, ["org.hydra.itch.provider"])],
      "itch"
    ),
    "plugin"
  );
});

test("disabling the plugin stops the integration instead of restoring native", () => {
  assert.equal(
    getShopIntegrationOwnership([itch(false)], "itch"),
    "plugin-disabled"
  );
});

test("uninstalling the plugin hands the store back to the native path", () => {
  assert.equal(
    getShopIntegrationOwnership(
      [plugin("org.example", "Example", true)],
      "itch"
    ),
    "native"
  );
});

test("one enabled owner is enough when a disabled package shares the store", () => {
  const disabled = plugin("org.example.disabled", "Old itch", false, [
    { id: "old", name: "Old itch", shop: "itch" },
  ]);

  assert.equal(
    getShopIntegrationOwnership([disabled, itch(true)], "itch"),
    "plugin"
  );
});

test("lists every declared provider with its plugin state", () => {
  const providers = listPluginIntegrationProviders([
    itch(true, ["org.hydra.itch.provider"]),
    plugin("org.example.catalogue", "Catalogue", false, [
      { id: "example", name: "Example", shop: "custom", actions: ["launch"] },
    ]),
  ]);

  assert.deepEqual(
    providers.map((provider) => [
      provider.providerId,
      provider.shop,
      provider.enabled,
      provider.active,
      provider.actions,
      provider.refreshIntervalMinutes,
    ]),
    [
      ["example", "custom", false, false, ["launch"], null],
      [
        "org.hydra.itch.provider",
        "itch",
        true,
        true,
        ["launch", "install"],
        360,
      ],
    ]
  );
});

test("the signed itch bridge exposes its key through the shared credential UI", () => {
  const installed = itch(true, ["org.hydra.itch.provider"]);
  installed.manifest.permissions = ["credentials:own", "integration:itch"];

  const [provider] = listPluginIntegrationProviders([installed]);

  assert.equal(provider.credential?.key, "itch-api-key");
  assert.equal(provider.credential?.label, "itch.io API key");
});

test("does not offer a plugin vault control without credential storage", () => {
  const installed = itch(true, ["org.hydra.itch.provider"]);
  installed.manifest.permissions = ["integration:itch"];

  const [provider] = listPluginIntegrationProviders([installed]);

  assert.equal(provider.credential, undefined);
});

test("a provider without actions or refresh keeps empty defaults", () => {
  const [provider] = listPluginIntegrationProviders([
    plugin("org.example", "Example", true, [
      { id: "provider", name: "Provider", shop: "steam" },
    ]),
  ]);

  assert.deepEqual(provider.actions, []);
  assert.equal(provider.refreshIntervalMinutes, null);
});

test("providers are sorted for a stable Integrations list", () => {
  const providers = listPluginIntegrationProviders([
    plugin("org.b", "Beta", true, [
      { id: "b.two", name: "Two", shop: "custom" },
      { id: "b.one", name: "One", shop: "custom" },
    ]),
    plugin("org.a", "Alpha", true, [
      { id: "a.one", name: "One", shop: "custom" },
    ]),
  ]);

  assert.deepEqual(
    providers.map((provider) => provider.providerId),
    ["a.one", "b.one", "b.two"]
  );
});
