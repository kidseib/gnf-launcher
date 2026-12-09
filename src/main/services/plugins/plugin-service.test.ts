import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import {
  getPluginProviderCredential,
  getShopIntegrationOwnership,
} from "../../../shared/plugins/integrations.ts";
import {
  comparePluginVersions,
  parsePluginManifest,
} from "../../../shared/plugins/manifest.ts";
import { ITCH_PLUGIN_ID } from "../../../shared/plugins/itch.ts";
import { RECOMP_PLUGIN_ID } from "../../../shared/plugins/recomplauncher.ts";
import { resolvePluginSettings } from "../../../shared/plugins/settings.ts";
import type {
  InstalledPlugin,
  PluginProviderCatalogue,
} from "../../../shared/plugins/types.js";
import {
  assertPublisherInstallAllowed,
  findOfficialPublisher,
  isTrustedOfficialPublisher,
  normalizePublisherRing,
} from "./plugin-publishers.ts";
import { PluginRepositoryService } from "./plugin-repository.ts";
import {
  normalizeProviderActionResult,
  resolveProviderLaunchExecutable,
  validateProviderExternalUrl,
} from "./provider-actions.ts";
import {
  readPluginSignatureKeyId,
  readTrustedPluginKeys,
  validateTrustedPluginKey,
  verifyPluginPackage,
} from "./plugin-signature.ts";
import {
  computePluginDigest,
  PluginStore,
  writeRegistry,
} from "./plugin-store.ts";

const requireModule = createRequire(import.meta.url);

interface PluginServiceLike {
  installFromPath(
    packagePath: string,
    options?: {
      expectedManifest?: {
        id: string;
        version: string;
        sdkVersion: number;
        permissions: string[];
        publisherKeyId?: string;
      };
      requireVerified?: boolean;
    }
  ): Promise<InstalledPlugin>;
  setAllowUnsigned(value: boolean): Promise<void>;
  setEnabled(pluginId: string, enabled: boolean): Promise<void>;
  getActiveSaveProviderSchema(): Promise<
    { key: string; type: string }[] | undefined
  >;
  getSettings(pluginId: string): Promise<Record<string, unknown>>;
  setGameSaveSettings(
    shop: string,
    objectId: string,
    settings: Record<string, string | boolean>
  ): Promise<Record<string, string | boolean>>;
  getManagedIntegration(pluginId: string, providerId: string): Promise<string>;
  listTrustedPluginKeys(): Promise<string[]>;
  addTrustedPluginKey(keyId: string, publicKey: string): Promise<string[]>;
  removeTrustedPluginKey(keyId: string): Promise<string[]>;
  uninstall(pluginId: string): Promise<void>;
  rollback(pluginId: string): Promise<InstalledPlugin>;
  seedBundledPlugins(sourceRoot: string): Promise<void>;
  list(): Promise<InstalledPlugin[]>;
  getProviderShopOwnership(
    shop: Parameters<typeof getShopIntegrationOwnership>[1]
  ): Promise<"native" | "plugin" | "plugin-disabled">;
  findProviderForGame(
    shop: "custom",
    objectId: string
  ): Promise<{
    pluginId: string;
    providerId: string;
    actions: string[];
    supportsPause: boolean;
  } | null>;
  listRepositories(): Promise<{ url: string }[]>;
  removeRepository(url: string): Promise<{ url: string }[]>;
  browseProvider(
    pluginId: string,
    providerId: string,
    options?: {
      signal?: AbortSignal;
      credential?: { key: string; value: string };
    }
  ): Promise<PluginProviderCatalogue>;
  hosts: Map<
    string,
    {
      stop: () => void;
      signal?: AbortSignal;
      enumerate?: (
        providerId: string,
        signal?: AbortSignal,
        mode?: "library" | "catalogue"
      ) => Promise<{ games: unknown[]; skipped: number }>;
    }
  >;
}

const sevenZipBinary =
  process.env.GNF_TEST_7ZIP_BINARY ??
  path.join(
    process.cwd(),
    "binaries",
    process.platform === "win32"
      ? "7z.exe"
      : process.platform === "darwin"
        ? "7zz"
        : "7zzs"
  );

const sevenZipStub = {
  listEntries: async (filePath: string) => {
    const output = execFileSync(sevenZipBinary, ["l", "-slt", filePath], {
      encoding: "utf8",
    });
    const entries: { path: string; size: number }[] = [];
    let currentPath: string | null = null;
    let currentSize = 0;
    for (const line of output.split(/\r?\n/)) {
      if (line.startsWith("Path = ")) {
        currentPath = line.slice("Path = ".length);
        currentSize = 0;
      } else if (line.startsWith("Size = ")) {
        currentSize = Number(line.slice("Size = ".length)) || 0;
      } else if (line === "") {
        if (currentPath && !currentPath.endsWith(".zip")) {
          entries.push({ path: currentPath, size: currentSize });
        }
        currentPath = null;
      }
    }
    return entries;
  },
  extractFile: async ({
    filePath,
    outputPath,
  }: {
    filePath: string;
    outputPath: string;
  }) => {
    execFileSync(sevenZipBinary, ["x", "-y", `-o${outputPath}`, filePath], {
      stdio: "ignore",
    });
  },
};

interface PluginServiceOptionsLike {
  baseDirectory: string;
  hostPath: string;
  store?: PluginStore;
  defaultRepositoryUrl?: string;
  defaultPublisher?: { keyId: string; publicKeyPem: string };
  defaultPublishers?: ReadonlyArray<{
    keyId: string;
    publicKeyPem: string;
    status: "active" | "legacy" | "retired";
    maxPackageVersion?: string;
  }>;
}

const loadPluginService = (): new (
  options: PluginServiceOptionsLike
) => PluginServiceLike => {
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
    electron: {
      safeStorage: {},
      shell: { openExternal: async () => undefined },
      app: { getVersion: () => "4.4.2-mi.13" },
    },
    "@main/level": { gamesSublevel: {} },
    "@main/branding": {
      BRAND: {
        extensions: {
          repositoryUrl: "",
          publishers: [],
        },
      },
    },
    "@main/services/logger": {
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    },
    "@main/services/system-path": {
      SystemPath: { getPath: () => os.tmpdir() },
    },
    "@main/services/7zip": { SevenZip: sevenZipStub },
    "@main/services/providers/provider-contract": {
      importProviderGames: async () => ({}),
    },
    "@main/services/free-save-sync": {
      FreeSaveSync: {
        getRuntimeState: async () => ({
          mode: "legacy",
          providerActive: false,
        }),
        getOverview: async () => ({ backups: [], newerBackup: null }),
        createBackup: async () => ({}),
        restoreBackup: async () => ({}),
        deleteBackup: async () => undefined,
        setEnabled: async () => undefined,
        setPullBeforeLaunch: async () => undefined,
        getGameSettings: async () => ({}),
        setGameSettings: async () => undefined,
        getFolderSuggestions: async () => ({ suggestions: [] }),
      },
      migrateLegacySaveSyncConfig: async () => true,
      setSaveHookRunner: () => undefined,
    },
    "@main/services/save-sync/config": {
      SAVE_SYNC_PLUGIN_ID: "gg.gamesnotfound.sync",
      getSaveSyncConfigStore: () => ({
        read: async () => ({
          mode: "legacy",
          legacyRetiredAt: null,
          games: saveSyncConfigGames,
        }),
        setRuntimeActive: () => undefined,
        activatePlugin: async () => ({}),
        deactivatePlugin: async () => ({}),
        getProviderSettings: async () => ({}),
        setProviderSettings: async (value: unknown) => {
          saveSyncConfigCalls.providerSettings.push(value);
        },
      }),
    },
    "../../../shared/plugins/itch.js": { ITCH_PLUGIN_ID },
    "../../../shared/plugins/recomplauncher.js": { RECOMP_PLUGIN_ID },
    "../../../shared/save-sync-feature.js": { SAVE_SYNC_SHIPPED: true },
    "../../../shared/plugins/settings.js": {
      normalizePluginSettings: (definitions: unknown, values?: unknown) =>
        values ?? definitions,
      resolvePluginSettings,
    },
    "../../../shared/plugins/manifest.js": {
      comparePluginVersions,
      parsePluginManifest,
    },
    "../../../shared/plugins/integrations.js": {
      getPluginProviderCredential,
      getShopIntegrationOwnership,
    },
    "./provider-actions.js": {
      isPathInside: (candidate: string, parent: string) =>
        candidate === parent || candidate.startsWith(`${parent}${path.sep}`),
      normalizeProviderActionResult,
      resolveProviderLaunchExecutable,
      validateProviderExternalUrl,
    },
    "./provider-jobs.js": {
      ProviderJobService: class {
        async initialize() {
          return;
        }
        async flush() {
          return;
        }
        async create() {
          return { id: "fixture", destination: os.tmpdir(), canPause: false };
        }
        async start() {
          return;
        }
        async complete() {
          return;
        }
        async fail() {
          return;
        }
        async cancel() {
          return { status: "cancelled" };
        }
        async get() {
          return null;
        }
        async finishCancellation() {
          return;
        }
        async markPluginJobsInterrupted() {
          return;
        }
      },
    },
    "../../../shared/plugins/provider-jobs.js": {
      providerJobFolderName: () => "Fixture Game",
    },
    "@main/services/window-manager": {
      WindowManager: { sendToAppWindows: () => undefined },
    },
    "@main/helpers": {
      launchGame: async () => undefined,
    },
    "./plugin-host-client.js": {
      PluginHostClient: class {
        stop() {
          return undefined;
        }
      },
    },
    "./plugin-signature.js": {
      readPluginSignatureKeyId,
      readTrustedPluginKeys,
      validateTrustedPluginKey,
      verifyPluginPackage,
    },
    "./plugin-publishers.js": {
      assertPublisherInstallAllowed,
      findOfficialPublisher,
      isTrustedOfficialPublisher,
      normalizePublisherRing,
    },
    "./plugin-repository.js": { PluginRepositoryService },
    "./plugin-store.js": {
      PluginStore,
      computePluginDigest,
      writeRegistry,
    },
  };
  const exports: Record<string, unknown> = {};
  new Function("exports", "require", "__dirname", outputText)(
    exports,
    (name: string) => stubs[name] ?? requireModule(name),
    path.join(process.cwd(), "src/main/services/plugins")
  );
  return exports.PluginService as new (
    options: PluginServiceOptionsLike
  ) => PluginServiceLike;
};

const saveSyncConfigCalls: { providerSettings: unknown[] } = {
  providerSettings: [],
};
let saveSyncConfigGames: Record<
  string,
  { enabled?: boolean; settings?: Record<string, unknown> }
> = {};

const createSaveProviderArchive = async (
  root: string,
  version: string,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"]
) => {
  const directory = await fsp.mkdtemp(path.join(root, "sync-package-"));
  await fsp.writeFile(
    path.join(directory, "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      id: "gg.gamesnotfound.sync",
      name: "GNF Sync",
      version,
      sdkVersion: 4,
      entry: "index.js",
      permissions: ["saves:manage", "saves:hooks", "ui:settings-panel"],
      settings: [
        {
          key: "enabled",
          label: "Enable GNF Sync",
          type: "boolean",
          default: false,
        },
      ],
      saveProvider: {
        id: "gg.gamesnotfound.sync.provider",
        name: "GNF Sync",
        backend: "folder",
        hooks: ["pre-launch-pull", "post-exit-backup"],
        perGameSettings: [
          { key: "enabled", label: "Sync", type: "boolean", default: false },
          {
            key: "conflictPolicy",
            label: "Conflict",
            type: "select",
            default: "ask",
            options: [
              { value: "ask", label: "Ask" },
              { value: "pull", label: "Pull" },
            ],
          },
        ],
      },
    })
  );
  await fsp.writeFile(path.join(directory, "index.js"), "module.exports = {};");
  const digest = await computePluginDigest(directory);
  await fsp.writeFile(
    path.join(directory, "signature.json"),
    JSON.stringify({
      algorithm: "ed25519",
      keyId: "repository-test",
      signature: sign(null, Buffer.from(digest, "hex"), privateKey).toString(
        "base64"
      ),
    })
  );
  const archive = path.join(root, `sync-${version}.hydraplugin`);
  execFileSync(sevenZipBinary, ["a", "-tzip", "-mx=0", archive, "."], {
    cwd: directory,
    stdio: "ignore",
  });
  return archive;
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

const repositoryManifest = (version: string) => ({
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
});

const createSignedArchive = async (
  root: string,
  version: string,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  signed = true,
  keyId = "repository-test"
) => {
  const directory = await fsp.mkdtemp(path.join(root, "repository-package-"));
  await fsp.writeFile(
    path.join(directory, "manifest.json"),
    JSON.stringify(repositoryManifest(version))
  );
  await fsp.writeFile(
    path.join(directory, "index.js"),
    `module.exports = { version: ${JSON.stringify(version)} };`
  );
  if (signed) {
    const digest = await computePluginDigest(directory);
    await fsp.writeFile(
      path.join(directory, "signature.json"),
      JSON.stringify({
        algorithm: "ed25519",
        keyId,
        signature: sign(null, Buffer.from(digest, "hex"), privateKey).toString(
          "base64"
        ),
      })
    );
  }
  const archive = path.join(
    root,
    `example-${signed ? "signed" : "unsigned"}-${version}.hydraplugin`
  );
  execFileSync(sevenZipBinary, ["a", "-tzip", "-mx=0", archive, "."], {
    cwd: directory,
    stdio: "ignore",
  });
  const bytes = await fsp.readFile(archive);
  return {
    archive,
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
};

test("installs from a real HTTP repository with approval, update rollback and cleanup", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-plugin-repository-")
  );
  const storeDirectory = path.join(root, "plugins");
  const packages = new Map<string, Buffer>();
  let index: {
    schemaVersion: number;
    name: string;
    plugins: Record<string, unknown>[];
  } = { schemaVersion: 1, name: "Test Repository", plugins: [] };
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname === "/index.json") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(index));
      return;
    }
    const bytes = packages.get(pathname);
    if (bytes) {
      response.writeHead(200, {
        "content-type": "application/octet-stream",
      });
      response.end(bytes);
      return;
    }
    response.writeHead(404).end();
  });

  try {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    await fsp.mkdir(storeDirectory, { recursive: true });

    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const repositoryUrl = `${origin}/index.json`;

    let failNextRegistryWrite = false;
    const store = new PluginStore(storeDirectory, async (base, registry) => {
      if (failNextRegistryWrite) {
        failNextRegistryWrite = false;
        throw new Error("injected-registry-write-failure");
      }
      await writeRegistry(base, registry);
    });

    const PluginService = loadPluginService();
    const service = new PluginService({
      baseDirectory: storeDirectory,
      hostPath: "unused",
      store,
    });
    await service.setAllowUnsigned(true);
    await service.addTrustedPluginKey(
      "repository-test",
      publicKey.export({ type: "spki", format: "pem" }).toString()
    );
    assert.deepEqual(await service.listTrustedPluginKeys(), [
      "repository-test",
    ]);
    await assert.rejects(
      service.addTrustedPluginKey(
        "not-ed25519",
        generateKeyPairSync("rsa", { modulusLength: 2048 })
          .publicKey.export({
            type: "spki",
            format: "pem",
          })
          .toString()
      ),
      /plugin\/trusted-key-not-ed25519/
    );

    const repositories = new PluginRepositoryService({
      baseDirectory: path.join(root, "repositories"),
      currentVersion: "4.4.2-mi.13",
      listInstalled: () => service.list(),
      installPackage: (packagePath, options) =>
        service.installFromPath(packagePath, options),
    });

    const pkg1 = await createSignedArchive(root, "1.0.0", privateKey);
    packages.set("/example-signed-1.0.0.hydraplugin", pkg1.bytes);
    const entry = (overrides: Record<string, unknown> = {}) => ({
      id: "org.example.provider",
      name: "Example",
      version: "1.0.0",
      sdkVersion: 1,
      permissions: ["library:import:custom"],
      minHydraVersion: "4.4.0",
      maxHydraVersion: "4.5.0",
      downloadUrl: `${origin}/example-signed-1.0.0.hydraplugin`,
      sha256: pkg1.sha256,
      changelog: "Initial release",
      ...overrides,
    });
    index = {
      schemaVersion: 1,
      name: "Test Repository",
      plugins: [entry()],
    };

    const sources = await repositories.addRepository(repositoryUrl);
    assert.equal(sources.length, 1);
    assert.equal(sources[0]?.index?.name, "Test Repository");
    assert.equal(sources[0]?.index?.plugins[0]?.version, "1.0.0");

    const reloadedRepositories = new PluginRepositoryService({
      baseDirectory: path.join(root, "repositories"),
      currentVersion: "4.4.2-mi.13",
      listInstalled: () => service.list(),
      installPackage: (packagePath, options) =>
        service.installFromPath(packagePath, options),
    });
    assert.equal(
      (await reloadedRepositories.listRepositories())[0]?.index?.name,
      "Test Repository"
    );

    await assert.rejects(
      repositories.install(repositoryUrl, "org.example.provider", [], {
        version: "1.0.0",
        sha256: pkg1.sha256,
      }),
      /plugin\/repository-permissions-not-approved/
    );
    assert.equal((await service.list()).length, 0);

    index.plugins = [entry({ sha256: "0".repeat(64) })];
    await assert.rejects(
      repositories.install(
        repositoryUrl,
        "org.example.provider",
        ["library:import:custom"],
        { version: "1.0.0", sha256: "0".repeat(64) }
      ),
      /plugin\/repository-integrity-mismatch/
    );
    assert.equal((await service.list()).length, 0);

    index.plugins = [
      entry({ minHydraVersion: "9.0.0", maxHydraVersion: "9.5.0" }),
    ];
    await assert.rejects(
      repositories.install(
        repositoryUrl,
        "org.example.provider",
        ["library:import:custom"],
        { version: "1.0.0", sha256: pkg1.sha256 }
      ),
      /plugin\/repository-incompatible-hydra/
    );
    assert.equal((await service.list()).length, 0);

    const unsigned = await createSignedArchive(
      root,
      "1.0.0",
      privateKey,
      false
    );
    packages.set("/example-unsigned-1.0.0.hydraplugin", unsigned.bytes);
    index.plugins = [
      entry({
        downloadUrl: `${origin}/example-unsigned-1.0.0.hydraplugin`,
        sha256: unsigned.sha256,
      }),
    ];
    await assert.rejects(
      repositories.install(
        repositoryUrl,
        "org.example.provider",
        ["library:import:custom"],
        { version: "1.0.0", sha256: unsigned.sha256 }
      ),
      /plugin\/repository-signature-required/
    );
    assert.equal((await service.list()).length, 0);

    index.plugins = [entry()];
    const installed = await repositories.install(
      repositoryUrl,
      "org.example.provider",
      ["library:import:custom"],
      { version: "1.0.0", sha256: pkg1.sha256 }
    );
    assert.equal(installed.manifest.version, "1.0.0");
    assert.equal(installed.trust, "verified");
    assert.equal(installed.publisherKeyId, "repository-test");

    const pkg2 = await createSignedArchive(root, "1.1.0", privateKey);
    packages.set("/example-signed-1.1.0.hydraplugin", pkg2.bytes);
    index.plugins = [
      entry({
        version: "1.1.0",
        downloadUrl: `${origin}/example-signed-1.1.0.hydraplugin`,
        sha256: pkg2.sha256,
        changelog: "Second release",
      }),
    ];
    await assert.rejects(
      repositories.install(
        repositoryUrl,
        "org.example.provider",
        ["library:import:custom"],
        { version: "1.0.0", sha256: pkg1.sha256 }
      ),
      /plugin\/repository-approval-stale/
    );
    assert.equal((await service.list())[0]?.manifest.version, "1.0.0");

    const updated = await repositories.install(
      repositoryUrl,
      "org.example.provider",
      ["library:import:custom"],
      { version: "1.1.0", sha256: pkg2.sha256 }
    );
    assert.equal(updated.manifest.version, "1.1.0");
    assert.equal(updated.canRollback, true);

    const rolledBack = await service.rollback("org.example.provider");
    assert.equal(rolledBack.manifest.version, "1.0.0");

    const pkg3 = await createSignedArchive(root, "1.2.0", privateKey);
    packages.set("/example-signed-1.2.0.hydraplugin", pkg3.bytes);
    index.plugins = [
      entry({
        version: "1.2.0",
        downloadUrl: `${origin}/example-signed-1.2.0.hydraplugin`,
        sha256: pkg3.sha256,
      }),
    ];
    failNextRegistryWrite = true;
    await assert.rejects(
      repositories.install(
        repositoryUrl,
        "org.example.provider",
        ["library:import:custom"],
        { version: "1.2.0", sha256: pkg3.sha256 }
      ),
      /injected-registry-write-failure/
    );
    const afterFailedUpdate = await service.list();
    assert.equal(afterFailedUpdate.length, 1);
    assert.equal(afterFailedUpdate[0]?.manifest.version, "1.0.0");
    assert.equal(afterFailedUpdate[0]?.error, null);

    const secondPublisher = generateKeyPairSync("ed25519");
    await service.addTrustedPluginKey(
      "publisher-two",
      secondPublisher.publicKey
        .export({ type: "spki", format: "pem" })
        .toString()
    );
    const otherPublisherPackage = await createSignedArchive(
      root,
      "1.3.0",
      secondPublisher.privateKey,
      true,
      "publisher-two"
    );
    await assert.rejects(
      service.installFromPath(otherPublisherPackage.archive, {
        requireVerified: true,
      }),
      /plugin\/publisher-mismatch/
    );
    assert.equal((await service.list())[0]?.manifest.version, "1.0.0");

    await service.setEnabled("org.example.provider", false);
    assert.equal((await service.list())[0]?.enabled, false);

    await service.setEnabled("org.example.provider", true);
    await service.removeTrustedPluginKey("repository-test");
    const revoked = (await service.list())[0];
    assert.equal(revoked?.enabled, false);
    assert.equal(revoked?.publisherKeyId, "repository-test");
    await assert.rejects(
      service.setEnabled("org.example.provider", true),
      /plugin\/publisher-key-revoked/
    );

    const dataDirectory = path.join(storeDirectory, "data");
    await fsp.mkdir(dataDirectory, { recursive: true });
    await fsp.writeFile(
      path.join(dataDirectory, "org.example.provider.json"),
      JSON.stringify({ apiKey: "fixture" })
    );
    await fsp.mkdir(path.join(storeDirectory, "credentials"), {
      recursive: true,
    });
    await fsp.writeFile(
      path.join(storeDirectory, "credentials", "org.example.provider.json"),
      JSON.stringify({ token: "fixture" })
    );
    await fsp.writeFile(
      path.join(dataDirectory, "unrelated-game-data.json"),
      JSON.stringify({ keep: true })
    );

    await service.uninstall("org.example.provider");
    assert.equal((await service.list()).length, 0);
    await assert.rejects(
      fsp.access(path.join(dataDirectory, "org.example.provider.json")),
      /ENOENT/
    );
    await assert.rejects(
      fsp.access(
        path.join(storeDirectory, "credentials", "org.example.provider.json")
      ),
      /ENOENT/
    );
    assert.equal(
      JSON.parse(
        await fsp.readFile(
          path.join(dataDirectory, "unrelated-game-data.json"),
          "utf8"
        )
      ).keep,
      true
    );

    await repositories.removeRepository(repositoryUrl);
    assert.equal((await repositories.listRepositories()).length, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("installs, enables, disables and uninstalls a save provider", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-save-plugin-"));
  const storeDirectory = path.join(root, "plugins");
  try {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    await fsp.mkdir(storeDirectory, { recursive: true });
    const store = new PluginStore(storeDirectory, writeRegistry);
    const PluginService = loadPluginService();
    const service = new PluginService({
      baseDirectory: storeDirectory,
      hostPath: "unused",
      store,
    });
    await service.setAllowUnsigned(true);
    await service.addTrustedPluginKey(
      "repository-test",
      publicKey.export({ type: "spki", format: "pem" }).toString()
    );
    saveSyncConfigCalls.providerSettings.length = 0;

    const archive = await createSaveProviderArchive(root, "1.0.0", privateKey);
    const installed = await service.installFromPath(archive, {
      requireVerified: true,
    });
    assert.equal(installed.manifest.saveProvider?.backend, "folder");

    const schema = await service.getActiveSaveProviderSchema();
    assert.deepEqual(
      schema?.map((definition) => definition.key),
      ["enabled", "conflictPolicy"]
    );
    const saved = await service.setGameSaveSettings("steam", "123", {
      enabled: true,
      conflictPolicy: "pull",
    });
    assert.deepEqual(saved, { enabled: true, conflictPolicy: "pull" });

    await service.setEnabled("gg.gamesnotfound.sync", false);
    assert.equal(await service.getActiveSaveProviderSchema(), undefined);

    await service.setEnabled("gg.gamesnotfound.sync", true);
    assert.ok(await service.getActiveSaveProviderSchema());

    await service.uninstall("gg.gamesnotfound.sync");
    assert.equal(saveSyncConfigCalls.providerSettings.length, 1);
    assert.deepEqual(await service.list(), []);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("arms the provider for games opted into the legacy manager", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-save-arm-"));
  const storeDirectory = path.join(root, "plugins");
  try {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    await fsp.mkdir(storeDirectory, { recursive: true });
    const store = new PluginStore(storeDirectory, writeRegistry);
    const PluginService = loadPluginService();
    const service = new PluginService({
      baseDirectory: storeDirectory,
      hostPath: "unused",
      store,
    });
    await service.setAllowUnsigned(true);
    await service.addTrustedPluginKey(
      "repository-test",
      publicKey.export({ type: "spki", format: "pem" }).toString()
    );

    saveSyncConfigGames = {};
    const freshArchive = await createSaveProviderArchive(
      root,
      "1.0.0",
      privateKey
    );
    await service.installFromPath(freshArchive, { requireVerified: true });
    assert.equal(
      (await service.getSettings("gg.gamesnotfound.sync")).enabled,
      false
    );

    await service.uninstall("gg.gamesnotfound.sync");
    saveSyncConfigGames = {
      "steam:123": { enabled: true, settings: { enabled: true } },
    };
    const migratedArchive = await createSaveProviderArchive(
      root,
      "1.0.1",
      privateKey
    );
    await service.installFromPath(migratedArchive, { requireVerified: true });
    assert.equal(
      (await service.getSettings("gg.gamesnotfound.sync")).enabled,
      true
    );
  } finally {
    saveSyncConfigGames = {};
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("migrates a verified mi.14 install to its publisher key", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-plugin-publisher-migration-")
  );
  try {
    const storeDirectory = path.join(root, "store");
    const store = new PluginStore(storeDirectory);
    const directory = await createPackage(root, "1.0.0");
    const { publicKey } = generateKeyPairSync("ed25519");
    const publicPem = publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    await fsp.writeFile(
      path.join(directory, "signature.json"),
      JSON.stringify({
        algorithm: "ed25519",
        keyId: "legacy-publisher",
        signature: "AA==",
      })
    );
    await store.installFromDirectory(directory, { trust: "verified" });

    const registryFile = path.join(storeDirectory, "registry.json");
    const registry = JSON.parse(await fsp.readFile(registryFile, "utf8"));
    delete registry.plugins["org.example.provider"].publisherKeyId;
    await fsp.writeFile(registryFile, JSON.stringify(registry));
    await fsp.writeFile(
      path.join(storeDirectory, "trusted-keys.json"),
      JSON.stringify({ "legacy-publisher": publicPem })
    );

    const PluginService = loadPluginService();
    const service = new PluginService({
      baseDirectory: storeDirectory,
      hostPath: "unused",
      store,
    });

    const migrated = (await service.list())[0];
    assert.equal(migrated?.publisherKeyId, "legacy-publisher");
    assert.equal(migrated?.enabled, true);

    await service.removeTrustedPluginKey("legacy-publisher");
    assert.equal((await service.list())[0]?.enabled, false);
    await assert.rejects(
      service.setEnabled("org.example.provider", true),
      /plugin\/publisher-key-revoked/
    );

    // The documented headless path is editing trusted-keys.json directly.
    // The next startup must reconcile that too, not only Settings removals.
    await fsp.writeFile(
      path.join(storeDirectory, "trusted-keys.json"),
      JSON.stringify({ "legacy-publisher": publicPem })
    );
    await service.setEnabled("org.example.provider", true);
    await fsp.writeFile(
      path.join(storeDirectory, "trusted-keys.json"),
      JSON.stringify({})
    );
    const restarted = new PluginService({
      baseDirectory: storeDirectory,
      hostPath: "unused",
      store,
    });
    assert.equal((await restarted.list())[0]?.enabled, false);

    // A verified package whose signature and binding are both gone cannot be
    // trusted by default; it must be disabled, not left enabled.
    await fsp.writeFile(
      path.join(storeDirectory, "trusted-keys.json"),
      JSON.stringify({ "legacy-publisher": publicPem })
    );
    await restarted.setEnabled("org.example.provider", true);
    await fsp.rm(
      path.join(
        storeDirectory,
        "installed",
        "org.example.provider",
        "signature.json"
      )
    );
    const withoutBinding = JSON.parse(await fsp.readFile(registryFile, "utf8"));
    delete withoutBinding.plugins["org.example.provider"].publisherKeyId;
    await fsp.writeFile(registryFile, JSON.stringify(withoutBinding));
    const unbound = new PluginService({
      baseDirectory: storeDirectory,
      hostPath: "unused",
      store,
    });
    assert.equal((await unbound.list())[0]?.enabled, false);
    await assert.rejects(
      unbound.setEnabled("org.example.provider", true),
      /plugin\/publisher-key-missing/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("seeds the default publisher key once and respects removal", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-publisher-seed-"));
  try {
    const { publicKey } = generateKeyPairSync("ed25519");
    const options = {
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
      defaultPublisher: {
        keyId: "gg.gamesnotfound.test",
        publicKeyPem: publicKey
          .export({ type: "spki", format: "pem" })
          .toString(),
      },
    };
    const service = new (loadPluginService())(options);
    assert.deepEqual(await service.listTrustedPluginKeys(), [
      "gg.gamesnotfound.test",
    ]);

    await service.removeTrustedPluginKey("gg.gamesnotfound.test");
    assert.deepEqual(await service.listTrustedPluginKeys(), []);

    // A deliberate revocation survives the next launch.
    const restarted = new (loadPluginService())(options);
    assert.deepEqual(await restarted.listTrustedPluginKeys(), []);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("seeds each publisher ring key once and never resurrects a removal", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-publisher-ring-"));
  try {
    const oldPublisher = generateKeyPairSync("ed25519");
    const newPublisher = generateKeyPairSync("ed25519");
    const oldKeyId = "gg.gamesnotfound.test.legacy";
    const newKeyId = "gg.gamesnotfound.test.active";
    const options = {
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
      defaultPublishers: [
        {
          keyId: oldKeyId,
          publicKeyPem: oldPublisher.publicKey
            .export({ type: "spki", format: "pem" })
            .toString(),
          status: "legacy" as const,
        },
        {
          keyId: newKeyId,
          publicKeyPem: newPublisher.publicKey
            .export({ type: "spki", format: "pem" })
            .toString(),
          status: "active" as const,
        },
      ],
    };
    const service = new (loadPluginService())(options);
    assert.deepEqual(await service.listTrustedPluginKeys(), [
      newKeyId,
      oldKeyId,
    ]);
    await service.removeTrustedPluginKey(newKeyId);
    assert.deepEqual(await service.listTrustedPluginKeys(), [oldKeyId]);

    const restarted = new (loadPluginService())(options);
    assert.deepEqual(await restarted.listTrustedPluginKeys(), [oldKeyId]);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("revoking a publisher disables its installed package and stays revoked", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "gnf-publisher-revoke-")
  );
  try {
    const publisher = generateKeyPairSync("ed25519");
    const keyId = "gg.gamesnotfound.test.revoke";
    const options = {
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
      defaultPublishers: [
        {
          keyId,
          publicKeyPem: publisher.publicKey
            .export({ type: "spki", format: "pem" })
            .toString(),
          status: "active" as const,
        },
      ],
    };
    const service = new (loadPluginService())(options);
    const pkg = await createSignedArchive(
      root,
      "1.0.0",
      publisher.privateKey,
      true,
      keyId
    );
    const installed = await service.installFromPath(pkg.archive, {
      requireVerified: true,
    });
    assert.equal(installed.enabled, true);
    const registryPath = path.join(options.baseDirectory, "registry.json");
    const registry = JSON.parse(await fsp.readFile(registryPath, "utf8"));
    delete registry.plugins[installed.manifest.id].publisherKeyId;
    await fsp.writeFile(registryPath, JSON.stringify(registry, null, 2));

    await service.removeTrustedPluginKey(keyId);
    const revoked = (await service.list())[0];
    assert.equal(revoked?.enabled, false);
    assert.equal((await service.list()).length, 1);

    const restarted = new (loadPluginService())(options);
    assert.deepEqual(await restarted.listTrustedPluginKeys(), []);
    assert.equal((await restarted.list())[0]?.enabled, false);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("seeds the default repository once and respects removal", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "gnf-repository-seed-")
  );
  const server = http.createServer((request, response) => {
    if (request.url === "/index.json") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ schemaVersion: 1, name: "Seeded", plugins: [] })
      );
      return;
    }
    response.writeHead(404).end();
  });

  try {
    const storeDirectory = path.join(root, "store");
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const defaultRepositoryUrl = `${origin}/index.json`;
    const createRepository = () =>
      new PluginRepositoryService({
        baseDirectory: storeDirectory,
        currentVersion: "1.0.0-beta.1",
        listInstalled: async () => [],
        installPackage: async () => {
          throw new Error("not-used");
        },
        defaultRepositoryUrl,
      });

    const repositories = createRepository();
    const seeded = await repositories.listRepositories();
    assert.equal(seeded.length, 1);
    assert.equal(seeded[0]?.url, defaultRepositoryUrl);

    await repositories.removeRepository(defaultRepositoryUrl);
    assert.equal((await repositories.listRepositories()).length, 0);

    // Restarting must not silently add the removed repository again.
    const restarted = createRepository();
    assert.equal((await restarted.listRepositories()).length, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("seeds a bundled package once and respects an explicit removal", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-bundled-seed-"));
  try {
    const sourceRoot = path.join(root, "bundled");
    await fsp.mkdir(sourceRoot, { recursive: true });
    await createPackage(sourceRoot, "1.0.0");
    const service = new (loadPluginService())({
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    });

    const id = "org.example.provider";
    const providerId = `${id}.catalog`;
    const mode = () => service.getManagedIntegration(id, providerId);
    assert.equal(await mode(), "native");
    await service.seedBundledPlugins(sourceRoot);
    let plugins = await service.list();
    assert.equal(plugins.length, 1);
    assert.equal(plugins[0]?.trust, "bundled");
    assert.equal(plugins[0]?.enabled, true);

    assert.equal(await mode(), "plugin");
    await service.setEnabled(id, false);
    assert.equal(await mode(), "unavailable");
    await service.setEnabled(id, true);
    assert.equal(await mode(), "plugin");
    await service.uninstall("org.example.provider");
    await service.seedBundledPlugins(sourceRoot);
    plugins = await service.list();
    const restarted = new (loadPluginService())({
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    });
    assert.equal(
      await restarted.getManagedIntegration(id, providerId),
      "unavailable"
    );
    assert.equal(plugins.length, 0);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("reports who owns a store while a provider is installed, disabled and removed", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-shop-ownership-"));
  try {
    const sourceRoot = path.join(root, "bundled");
    await fsp.mkdir(sourceRoot, { recursive: true });
    await createPackage(sourceRoot, "1.0.0");
    const service = new (loadPluginService())({
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    });

    assert.equal(await service.getProviderShopOwnership("custom"), "native");

    await service.seedBundledPlugins(sourceRoot);
    assert.equal(await service.getProviderShopOwnership("custom"), "plugin");

    await service.setEnabled("org.example.provider", false);
    assert.equal(
      await service.getProviderShopOwnership("custom"),
      "plugin-disabled"
    );

    await service.uninstall("org.example.provider");
    assert.equal(await service.getProviderShopOwnership("custom"), "native");
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("updates a bundled package but does not undo a deliberate rollback", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "hydra-bundled-update-")
  );
  try {
    const sourceRoot = path.join(root, "bundled");
    await fsp.mkdir(sourceRoot, { recursive: true });
    const packageDirectory = await createPackage(sourceRoot, "1.0.0");
    const service = new (loadPluginService())({
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    });

    await service.seedBundledPlugins(sourceRoot);
    const manifest = JSON.parse(
      await fsp.readFile(path.join(packageDirectory, "manifest.json"), "utf8")
    );
    await fsp.writeFile(
      path.join(packageDirectory, "manifest.json"),
      JSON.stringify({ ...manifest, version: "1.1.0" })
    );
    await service.seedBundledPlugins(sourceRoot);
    assert.equal((await service.list())[0]?.manifest.version, "1.1.0");

    await service.rollback("org.example.provider");
    assert.equal((await service.list())[0]?.manifest.version, "1.0.0");
    await service.seedBundledPlugins(sourceRoot);
    assert.equal((await service.list())[0]?.manifest.version, "1.0.0");
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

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

test("an old unsigned package cannot claim a managed provider identity after upgrade", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "gnf-managed-publisher-")
  );
  try {
    const PluginService = loadPluginService();
    const options = {
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    };
    const oldService = new PluginService(options);
    await oldService.setAllowUnsigned(true);
    const directory = await createPackage(root, "1.0.0");
    const manifestPath = path.join(directory, "manifest.json");
    const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
    await fsp.writeFile(
      manifestPath,
      JSON.stringify({ ...manifest, id: ITCH_PLUGIN_ID })
    );
    const oldPlugin = await oldService.installFromPath(directory);
    assert.equal(oldPlugin.enabled, true);

    const officialKey = generateKeyPairSync("ed25519").publicKey;
    const newService = new PluginService({
      ...options,
      defaultPublisher: {
        keyId: "test-publisher",
        publicKeyPem: officialKey
          .export({ format: "pem", type: "spki" })
          .toString(),
      },
    });
    assert.equal((await newService.list())[0]?.enabled, false);
    await assert.rejects(
      newService.setEnabled(ITCH_PLUGIN_ID, true),
      /plugin\/managed-publisher-required/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("browses an SDK 3 owned game without writing library state or exposing local paths", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-catalogue-"));
  const pluginId = "org.example.provider";
  const providerId = "org.example.provider.catalog";
  const Host = loadPluginService();
  const service = new Host({
    baseDirectory: path.join(root, "store"),
    hostPath: "unused",
  });
  try {
    await service.setAllowUnsigned(true);
    const directory = await createPackage(root, "1.0.0");
    const manifestPath = path.join(directory, "manifest.json");
    const manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
    await fsp.writeFile(
      manifestPath,
      JSON.stringify({
        ...manifest,
        sdkVersion: 3,
        permissions: [
          ...manifest.permissions,
          "credentials:own",
          "provider:install:custom",
        ],
        providers: [
          {
            id: providerId,
            name: "Test",
            shop: "custom",
            catalogue: true,
            actions: ["install"],
            jobs: ["install"],
            supportsPause: true,
            credential: { key: "session", label: "Account session" },
          },
        ],
      })
    );
    await service.installFromPath(directory);
    const controller = new AbortController();
    let browseMode: string | undefined;
    service.hosts.set(pluginId, {
      signal: controller.signal,
      stop: () => controller.abort(),
      enumerate: async (_providerId, _signal, mode) => {
        browseMode = mode;
        return {
          games: [
            {
              objectId: "game-one",
              title: "Owned Game",
              executablePath: "/path/not-to-expose",
            },
          ],
          skipped: 1,
        };
      },
    });
    assert.deepEqual(
      await service.findProviderForGame(
        "custom",
        `${pluginId}_${providerId}_game-one`
      ),
      {
        pluginId,
        providerId,
        name: "Test",
        actions: ["install"],
        jobs: ["install"],
        supportsPause: true,
      }
    );
    assert.equal(
      await service.findProviderForGame("custom", "another-game"),
      null
    );

    const catalogue = await service.browseProvider(pluginId, providerId);
    assert.equal(browseMode, "catalogue");
    assert.deepEqual(catalogue, {
      games: [
        {
          objectId: `${pluginId}_${providerId}_game-one`,
          title: "Owned Game",
          coverImageUrl: null,
        },
      ],
      skipped: 1,
    });
    await assert.rejects(
      service.browseProvider(pluginId, providerId, {
        credential: { key: "other", value: "fixture" },
      }),
      /provider-credential-not-declared/
    );
    await assert.rejects(
      service.browseProvider(pluginId, providerId, {
        signal: AbortSignal.abort(),
      }),
      /plugin\/cancelled/
    );
    await service.setEnabled(pluginId, false);
    assert.equal(controller.signal.aborted, true);
    await assert.rejects(
      service.browseProvider(pluginId, providerId),
      /plugin\/disabled/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("still verifies a package signed before the key ring existed", async () => {
  const root = await fsp.mkdtemp(
    path.join(os.tmpdir(), "gnf-legacy-signature-")
  );
  try {
    const activePublisher = generateKeyPairSync("ed25519");
    const service = new (loadPluginService())({
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
      defaultPublishers: [
        {
          keyId: "gg.gamesnotfound.extensions",
          publicKeyPem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAgYEh4IsoWMnYADI97DmU+WfWHo6cysTktoYv6zneMMo=
-----END PUBLIC KEY-----
`,
          status: "legacy",
          maxPackageVersion: "1.0.1",
        },
        {
          keyId: "gg.gamesnotfound.extensions.2026",
          publicKeyPem: activePublisher.publicKey
            .export({ type: "spki", format: "pem" })
            .toString(),
          status: "active",
        },
      ],
    });
    const installed = await service.installFromPath(
      fileURLToPath(
        new URL(
          "./fixtures/gnf-example-catalogue-1.0.0.gnfplugin",
          import.meta.url
        )
      ),
      { requireVerified: true }
    );
    assert.equal(installed.publisherKeyId, "gg.gamesnotfound.extensions");
    assert.equal(installed.trust, "verified");
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("migrates an installed official package to the active key without enabling downgrades", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-key-rotation-"));
  try {
    const oldPublisher = generateKeyPairSync("ed25519");
    const newPublisher = generateKeyPairSync("ed25519");
    const oldKeyId = "gg.gamesnotfound.test.legacy";
    const newKeyId = "gg.gamesnotfound.test.active";
    const oldPublicKey = oldPublisher.publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    const newPublicKey = newPublisher.publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    const options = {
      baseDirectory: path.join(root, "store"),
      hostPath: "unused",
    };
    const PluginService = loadPluginService();

    const beforeRotation = new PluginService({
      ...options,
      defaultPublishers: [
        { keyId: oldKeyId, publicKeyPem: oldPublicKey, status: "active" },
      ],
    });
    const oldPackage = await createSignedArchive(
      root,
      "1.0.0",
      oldPublisher.privateKey,
      true,
      oldKeyId
    );
    const oldInstall = await beforeRotation.installFromPath(
      oldPackage.archive,
      {
        requireVerified: true,
      }
    );
    assert.equal(oldInstall.publisherKeyId, oldKeyId);

    const afterRotation = new PluginService({
      ...options,
      defaultPublishers: [
        { keyId: oldKeyId, publicKeyPem: oldPublicKey, status: "legacy" },
        { keyId: newKeyId, publicKeyPem: newPublicKey, status: "active" },
      ],
    });
    assert.equal((await afterRotation.list())[0]?.enabled, true);

    const newPackage = await createSignedArchive(
      root,
      "1.1.0",
      newPublisher.privateKey,
      true,
      newKeyId
    );
    const updated = await afterRotation.installFromPath(newPackage.archive, {
      expectedManifest: {
        id: "org.example.provider",
        version: "1.1.0",
        sdkVersion: 1,
        permissions: ["library:import:custom"],
        publisherKeyId: newKeyId,
      },
      requireVerified: true,
    });
    assert.equal(updated.publisherKeyId, newKeyId);

    const reversePackage = await createSignedArchive(
      root,
      "1.2.0",
      oldPublisher.privateKey,
      true,
      oldKeyId
    );
    await assert.rejects(
      afterRotation.installFromPath(reversePackage.archive, {
        requireVerified: true,
      }),
      /plugin\/publisher-transition-not-allowed/
    );
    assert.equal((await afterRotation.list())[0]?.manifest.version, "1.1.0");

    await assert.rejects(
      afterRotation.installFromPath(newPackage.archive, {
        expectedManifest: {
          id: "org.example.provider",
          version: "1.1.0",
          sdkVersion: 1,
          permissions: ["library:import:custom"],
          publisherKeyId: oldKeyId,
        },
        requireVerified: true,
      }),
      /plugin\/repository-publisher-mismatch/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
