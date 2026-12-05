import assert from "node:assert/strict";
import test from "node:test";

import {
  assertPluginCompatible,
  parsePluginRepositoryIndex,
  parseTrustedRepositoryUrl,
} from "./repository.js";

const entry = (overrides: Record<string, unknown> = {}) => ({
  id: "org.example.provider",
  name: "Example",
  version: "1.0.0",
  sdkVersion: 1,
  permissions: ["library:import:custom"],
  minHydraVersion: "4.4.0",
  maxHydraVersion: "4.5.0",
  downloadUrl: "https://example.org/plugin.hydraplugin",
  sha256: "a".repeat(64),
  changelog: "Initial",
  ...overrides,
});

const index = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  name: "Example repository",
  plugins: [entry()],
  ...overrides,
});

test("trusted repositories require HTTPS except on loopback", () => {
  assert.equal(
    parseTrustedRepositoryUrl("https://example.org/index.json").protocol,
    "https:"
  );
  assert.equal(
    parseTrustedRepositoryUrl("http://localhost:8080/index.json").hostname,
    "localhost"
  );
  assert.throws(
    () => parseTrustedRepositoryUrl("http://example.org/index.json"),
    /plugin\/repository-https-required/
  );
  assert.throws(
    () => parseTrustedRepositoryUrl("https://user:pass@example.org/index.json"),
    /plugin\/repository-credentials-not-allowed/
  );
});

test("parses and normalizes a repository index", () => {
  const parsed = parsePluginRepositoryIndex(index());
  assert.equal(parsed.name, "Example repository");
  assert.deepEqual(parsed.plugins[0]?.permissions, ["library:import:custom"]);
  assert.equal(parsed.plugins[0]?.sha256, "a".repeat(64));
});

test("rejects malformed indexes, duplicate ids and downgrade-prone bounds", () => {
  assert.throws(
    () => parsePluginRepositoryIndex(index({ schemaVersion: 2 })),
    /plugin\/repository-invalid:schema-version/
  );
  assert.throws(
    () =>
      parsePluginRepositoryIndex(
        index({ plugins: [entry(), entry({ name: "Duplicate" })] })
      ),
    /plugin\/repository-invalid:duplicate-plugin/
  );
  assert.throws(
    () =>
      parsePluginRepositoryIndex(
        index({ plugins: [entry({ sha256: "nope" })] })
      ),
    /plugin\/repository-invalid:sha256/
  );
  assert.throws(
    () =>
      parsePluginRepositoryIndex(
        index({
          plugins: [
            entry({ minHydraVersion: "4.5.0", maxHydraVersion: "4.4.0" }),
          ],
        })
      ),
    /plugin\/repository-invalid:compatibility/
  );
  assert.throws(
    () =>
      parsePluginRepositoryIndex(
        index({ plugins: [entry({ id: "com.example.bad" })] })
      ),
    /plugin\/repository-invalid:id/
  );
});

test("binds an entry to an optional publisher key id", () => {
  const parsed = parsePluginRepositoryIndex(
    index({
      plugins: [entry({ publisherKeyId: "gg.gamesnotfound.extensions.2026" })],
    })
  );
  assert.equal(
    parsed.plugins[0]?.publisherKeyId,
    "gg.gamesnotfound.extensions.2026"
  );
  assert.throws(
    () =>
      parsePluginRepositoryIndex(
        index({ plugins: [entry({ publisherKeyId: "not a key id" })] })
      ),
    /plugin\/repository-invalid:publisherKeyId/
  );
});

test("enforces Hydra compatibility bounds", () => {
  const plugin = parsePluginRepositoryIndex(index()).plugins[0]!;
  assert.doesNotThrow(() => assertPluginCompatible(plugin, "4.4.2-mi.13"));
  assert.throws(
    () => assertPluginCompatible(plugin, "4.3.9"),
    /plugin\/repository-incompatible-hydra/
  );
  assert.throws(
    () => assertPluginCompatible(plugin, "4.6.0"),
    /plugin\/repository-incompatible-hydra/
  );
});
