import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { PluginStore, writeRegistry } from "./plugin-store.ts";

const manifest = (version = "1.0.0", id = "org.example.provider") => ({
  schemaVersion: 1,
  id,
  name: "Example",
  version,
  sdkVersion: 1,
  entry: "index.js",
  permissions: ["library:import:custom"],
  providers: [
    { id: "org.example.provider.catalog", name: "Example", shop: "custom" },
  ],
});

const createPackage = async (
  root: string,
  overrides: Partial<ReturnType<typeof manifest>> = {},
  entry = "module.exports = {}"
) => {
  const directory = path.join(
    root,
    `package-${Math.random().toString(36).slice(2)}`
  );
  await fsp.mkdir(directory, { recursive: true });
  await fsp.writeFile(
    path.join(directory, "manifest.json"),
    JSON.stringify({ ...manifest(), ...overrides })
  );
  await fsp.writeFile(path.join(directory, "index.js"), entry);
  return directory;
};

test("installs, lists, disables and removes a plugin", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-plugin-store-"));
  try {
    const store = new PluginStore(path.join(root, "store"));
    const source = await createPackage(root);
    const installed = await store.installFromDirectory(source);

    assert.equal(installed.manifest.id, "org.example.provider");
    assert.equal(installed.enabled, true);
    assert.match(installed.digest, /^[a-f0-9]{64}$/);

    await store.setEnabled("org.example.provider", false);
    assert.equal((await store.get("org.example.provider"))?.enabled, false);

    await store.uninstall("org.example.provider");
    assert.equal(await store.get("org.example.provider"), null);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("keeps the previous version for rollback", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-plugin-rollback-")
  );
  try {
    const store = new PluginStore(path.join(root, "store"));
    await store.installFromDirectory(
      await createPackage(root, { version: "1.0.0" })
    );
    await store.installFromDirectory(
      await createPackage(root, { version: "1.1.0" })
    );
    assert.equal(
      (await store.get("org.example.provider"))?.manifest.version,
      "1.1.0"
    );

    const rolledBack = await store.rollback("org.example.provider");
    assert.equal(rolledBack.manifest.version, "1.0.0");
    assert.equal(
      (await store.get("org.example.provider"))?.manifest.version,
      "1.0.0"
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("restores the current version when a rollback cannot write its registry", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-plugin-rollback-write-")
  );
  try {
    let failWrite = false;
    const store = new PluginStore(
      path.join(root, "store"),
      async (baseDirectory, registry) => {
        if (failWrite) throw new Error("injected-rollback-registry-failure");
        await writeRegistry(baseDirectory, registry);
      }
    );
    await store.installFromDirectory(
      await createPackage(root, { version: "1.0.0" })
    );
    await store.installFromDirectory(
      await createPackage(root, { version: "2.0.0" })
    );

    failWrite = true;
    await assert.rejects(
      store.rollback("org.example.provider"),
      /injected-rollback-registry-failure/
    );
    const current = await store.get("org.example.provider");
    assert.equal(current?.manifest.version, "2.0.0");
    // The failed attempt must not consume the rollback copy: the registry was
    // not written, so a later retry can still restore the previous version.
    assert.equal(current?.canRollback, true);
    assert.equal(current?.error, null);

    failWrite = false;
    const rolledBack = await store.rollback("org.example.provider");
    assert.equal(rolledBack.manifest.version, "1.0.0");
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("rejects downgrades and symlinked package files", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-plugin-unsafe-")
  );
  try {
    const store = new PluginStore(path.join(root, "store"));
    await store.installFromDirectory(
      await createPackage(root, { version: "2.0.0" })
    );

    await assert.rejects(
      store.installFromDirectory(
        await createPackage(root, { version: "1.0.0" })
      ),
      /plugin\/downgrade-not-allowed/
    );

    const symlinkPackage = await createPackage(root);
    await fsp.symlink(
      path.join(root, "outside.txt"),
      path.join(symlinkPackage, "escape.js")
    );
    await assert.rejects(
      store.installFromDirectory(symlinkPackage),
      /plugin\/package-symlink-not-allowed/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
