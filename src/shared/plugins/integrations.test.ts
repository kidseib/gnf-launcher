import assert from "node:assert/strict";
import test from "node:test";

import {
  getShopIntegrationOwnership,
  hasNativeIntegrationCard,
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

const bundledGog = (activeProviders: string[] = []) =>
  plugin(
    "gg.gamesnotfound.gog",
    "GOG",
    true,
    [
      {
        id: "gg.gamesnotfound.gog.library",
        name: "GOG",
        shop: "custom",
        catalogue: true,
        actions: ["launch", "install", "update", "uninstall"],
      },
    ],
    activeProviders
  );

/** A third-party package that declares the same store as a native card. */
const thirdPartyItch = (enabled = true, activeProviders: string[] = []) =>
  plugin(
    "org.example.itchlib",
    "Example itch library",
    enabled,
    [
      {
        id: "org.example.itchlib.provider",
        name: "itch.io (third party)",
        shop: "itch",
        actions: ["launch"],
      },
    ],
    activeProviders
  );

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

test("lists every declared third-party provider with its plugin state", () => {
  const providers = listPluginIntegrationProviders([
    thirdPartyItch(true, ["org.example.itchlib.provider"]),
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
      ["org.example.itchlib.provider", "itch", true, true, ["launch"], null],
    ]
  );
});

/**
 * The regression the Integrations page shipped with: the bundled GOG and
 * itch.io packages are the transport behind the native cards, so listing their
 * providers again put a second "GOG"/"itch.io" row ("Waiting for plugin
 * host") under the real one.
 */
test("a provider with a native card is never listed twice", () => {
  const providers = listPluginIntegrationProviders([
    bundledGog(),
    itch(true, ["org.hydra.itch.provider"]),
    plugin("gg.gamesnotfound.recomplauncher", "RecompLauncher", true, [
      {
        id: "gg.gamesnotfound.recomplauncher.library",
        name: "RecompLauncher",
        shop: "custom",
        catalogue: true,
        actions: ["launch"],
      },
    ]),
    plugin("org.example.catalogue", "Catalogue", true, [
      { id: "example", name: "Example", shop: "custom", actions: ["launch"] },
    ]),
  ]);

  assert.deepEqual(
    providers.map((provider) => provider.providerId),
    ["example"]
  );
  assert.equal(hasNativeIntegrationCard("gg.gamesnotfound.gog"), true);
  assert.equal(hasNativeIntegrationCard("org.hydra.itch"), true);
  assert.equal(
    hasNativeIntegrationCard("gg.gamesnotfound.recomplauncher"),
    true
  );
  // A third-party package keeps its row even for a store with a native card.
  assert.equal(hasNativeIntegrationCard("org.example.itchlib"), false);
});

test("the signed itch bridge exposes its key through the shared credential UI", () => {
  const installed = thirdPartyItch(true, ["org.example.itchlib.provider"]);
  installed.manifest.permissions = ["credentials:own", "integration:itch"];

  const [provider] = listPluginIntegrationProviders([installed]);

  assert.equal(provider.credential?.key, "itch-api-key");
  assert.equal(provider.credential?.label, "itch.io API key");
});

test("does not offer a plugin vault control without credential storage", () => {
  const installed = thirdPartyItch(true, ["org.example.itchlib.provider"]);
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
