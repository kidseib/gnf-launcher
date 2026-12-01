import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

import { computePluginDigest, PluginStore } from "./plugin-store.ts";

const requireModule = createRequire(import.meta.url);

interface PluginServiceLike {
  installFromPath(packagePath: string): Promise<{ manifest: { id: string } }>;
  setAllowUnsigned(value: boolean): Promise<void>;
  hosts: Map<string, { stop: () => void }>;
}

const loadPluginService = (): new (options: {
  baseDirectory: string;
  hostPath: string;
}) => PluginServiceLike => {
  const filename = "src/main/services/plugins/plugin-service.ts";
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
    fileName: filename,
  });

  const stubs: Record<string, unknown> = {
    electron: { safeStorage: {} },
    "@main/level": { gamesSublevel: {} },
    "@main/services/logger": {
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    },
    "@main/services/system-path": {
      SystemPath: { getPath: () => os.tmpdir() },
    },
    "@main/services/7zip": { SevenZip: {} },
    "@main/services/providers/provider-contract": {
      importProviderGames: async () => ({}),
    },
    "../../../shared/plugins/settings.js": {
      normalizePluginSettings: (definitions: unknown) => definitions,
      resolvePluginSettings: () => ({}),
    },
    "./plugin-host-client.js": {
      PluginHostClient: class {
        stop() {
          return undefined;
        }
      },
    },
    "./plugin-signature.js": {
      readTrustedPluginKeys: async () => new Map(),
      verifyPluginPackage: async () => ({ trust: "unsigned" }),
    },
    "./plugin-store.js": { PluginStore, computePluginDigest },
  };
  const exports: Record<string, unknown> = {};
  new Function("exports", "require", "__dirname", outputText)(
    exports,
    (name: string) => stubs[name] ?? requireModule(name),
    path.join(process.cwd(), "src/main/services/plugins")
  );
  return exports.PluginService as new (options: {
    baseDirectory: string;
    hostPath: string;
  }) => PluginServiceLike;
};

const createPackage = async (root: string, version: string) => {
  const directory = await fsp.mkdtemp(path.join(root, "package-"));
  await fsp.writeFile(
    path.join(directory, "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "org.example.provider",
      name: "Example",
      version,
      sdkVersion: 1,
      entry: "index.js",
      permissions: ["library:import:custom"],
      providers: [
        {
          id: "org.example.provider.catalog",
          name: "Example",
          shop: "custom",
        },
      ],
    })
  );
  await fsp.writeFile(path.join(directory, "index.js"), "module.exports = {};");
  return directory;
};

test("stops a running host when a plugin update replaces its package", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-plugin-update-")
  );
  try {
    const PluginService = loadPluginService();
    const service = new PluginService({
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    });
    await service.setAllowUnsigned(true);

    const installed = await service.installFromPath(
      await createPackage(root, "1.0.0")
    );
    let stops = 0;
    service.hosts.set(installed.manifest.id, {
      stop: () => {
        stops += 1;
      },
    });

    const updated = await service.installFromPath(
      await createPackage(root, "1.1.0")
    );

    assert.equal(updated.manifest.id, installed.manifest.id);
    assert.equal(stops, 1);
    assert.equal(service.hosts.has(installed.manifest.id), false);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
