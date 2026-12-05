import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const providerDir = path.resolve("resources/plugins/itch-provider");

const readManifest = async () =>
  JSON.parse(
    await fsp.readFile(path.join(providerDir, "manifest.json"), "utf8")
  );

const readEntry = () =>
  fsp.readFile(path.join(providerDir, "index.js"), "utf8");

test("the bundled itch provider declares account installs on SDK 3", async () => {
  const manifest = await readManifest();
  assert.equal(manifest.id, "org.hydra.itch");
  assert.equal(manifest.sdkVersion, 3);
  assert.equal(manifest.permissions.includes("integration:itch"), true);

  const provider = manifest.providers?.[0];
  assert.equal(provider?.shop, "itch");
  assert.deepEqual(provider?.actions, [
    "launch",
    "install",
    "update",
    "uninstall",
  ]);
  assert.deepEqual(provider?.jobs, ["install", "update", "uninstall"]);

  for (const action of ["install", "update", "uninstall"]) {
    assert.equal(
      manifest.permissions.includes(`provider:${action}:itch`),
      true,
      `provider:${action}:itch`
    );
  }
  assert.equal(manifest.permissions.includes("credentials:own"), false);
});

test("the provider delegates account and installs to the host bridge", async () => {
  const entry = await readEntry();
  for (const call of [
    "hydra.integrations.itch.connected",
    "hydra.integrations.itch.owned",
    "hydra.integrations.itch.install",
    "hydra.integrations.itch.uninstall",
  ]) {
    assert.equal(entry.includes(call), true, call);
  }
  // The plugin never reads or stores the key itself.
  assert.equal(entry.includes("credentials"), false);
  assert.equal(entry.includes("itch-api-key"), false);
});
