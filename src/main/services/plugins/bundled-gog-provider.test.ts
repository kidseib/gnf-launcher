import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { parsePluginManifest } from "../../../shared/plugins/manifest.ts";

const pluginRoot = path.resolve("resources/plugins/gog-provider");
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface GogBridge {
  connected: () => Promise<unknown>;
  library: (params: unknown) => Promise<unknown>;
  install: (params: Record<string, unknown>) => Promise<unknown>;
  uninstall: (params: Record<string, unknown>) => Promise<unknown>;
}

type Provider = {
  id: string;
  enumerate: () => Promise<unknown>;
  launch: (context: Record<string, unknown>) => Promise<unknown>;
  install: (context: Record<string, unknown>) => Promise<unknown>;
  update: (context: Record<string, unknown>) => Promise<unknown>;
  uninstall: (context: Record<string, unknown>) => Promise<unknown>;
};

const loadProvider = (overrides: Partial<GogBridge> = {}) => {
  let provider: Provider | null = null;
  const calls: Array<{ method: string; params: unknown }> = [];
  const bridge: GogBridge = {
    connected: async () => {
      calls.push({ method: "gog.connected", params: null });
      return { connected: true, username: "fixture-player" };
    },
    library: async (params) => {
      calls.push({ method: "gog.library", params });
      return {
        games: [
          {
            objectId: "1443370743",
            title: "Fixture Game",
            coverImageUrl: "https://img.example/cover.jpg",
            iconUrl: null,
            installed: true,
            executablePath: "D:/GOG/Fixture Game/FixtureGame.exe",
            installFolder: "D:/GOG/Fixture Game",
            providerVersion: "1.0",
          },
          {
            objectId: "9",
            title: "Other Game",
            coverImageUrl: null,
            iconUrl: null,
            installed: false,
            executablePath: null,
            installFolder: null,
            providerVersion: null,
          },
        ],
        skipped: 0,
      };
    },
    install: async (params) => {
      calls.push({ method: "gog.install", params });
      return {
        installFolder: params.destination,
        executablePath: `${params.destination}/FixtureGame.exe`,
        version: "2.0",
        sizeBytes: 4_096,
      };
    },
    uninstall: async (params) => {
      calls.push({ method: "gog.uninstall", params });
      return { removed: true };
    },
    ...overrides,
  };
  const context = vm.createContext({
    hydra: {
      integrations: { gog: bridge },
      registerProvider: (definition: Provider) => {
        provider = definition;
      },
      warn: () => {},
    },
  });
  new vm.Script(
    fs.readFileSync(path.join(pluginRoot, "index.js"), "utf8")
  ).runInContext(context);
  assert.ok(provider);
  return { provider: provider as Provider, calls };
};

const job = (action: "install" | "update") => ({
  jobId: "job-1",
  destination: "D:/GOG/Fixture Game",
  action,
  canPause: false,
});

test("the bundled GOG manifest declares account, install and removal capabilities", () => {
  const manifest = parsePluginManifest(
    JSON.parse(fs.readFileSync(path.join(pluginRoot, "manifest.json"), "utf8"))
  );
  assert.equal(manifest.id, "gg.gamesnotfound.gog");
  assert.equal(manifest.version, "0.3.0");
  assert.deepEqual(manifest.providers?.[0]?.actions, [
    "launch",
    "install",
    "update",
    "uninstall",
  ]);
  assert.deepEqual(manifest.providers?.[0]?.jobs, [
    "install",
    "update",
    "uninstall",
  ]);
  assert.ok(manifest.permissions.includes("integration:gog"));
  assert.equal(
    manifest.permissions.includes("credentials:own"),
    false,
    "the token never reaches plugin code"
  );
  assert.equal(manifest.providers?.[0]?.credential, undefined);
});

test("enumerate reads the native library and reports honest install state", async () => {
  const { provider, calls } = loadProvider();
  const games = (await provider.enumerate()) as Array<Record<string, unknown>>;

  assert.deepEqual(
    calls.map((call) => call.method),
    ["gog.connected", "gog.library"]
  );
  assert.deepEqual(plain(games[0]), {
    objectId: "1443370743",
    title: "Fixture Game",
    coverImageUrl: "https://img.example/cover.jpg",
    iconUrl: null,
    installed: true,
    executablePath: "D:/GOG/Fixture Game/FixtureGame.exe",
    installFolder: "D:/GOG/Fixture Game",
    providerVersion: "1.0",
  });
  assert.equal(games[1]?.installed, false);
});

test("a signed-out account is refused with a sentence instead of an empty library", async () => {
  const { provider } = loadProvider({
    connected: async () => ({ connected: false, username: null }),
  });
  await assert.rejects(provider.enumerate(), /Connect your GOG account/);
});

test("install and update hand the job to the native installer", async () => {
  const { provider, calls } = loadProvider();
  const installed = await provider.install({
    objectId: "9",
    title: "Other Game",
    job: job("install"),
  });
  assert.deepEqual(plain(calls[0]), {
    method: "gog.install",
    params: {
      objectId: "9",
      title: "Other Game",
      destination: "D:/GOG/Fixture Game",
      jobId: "job-1",
    },
  });
  assert.deepEqual(plain(installed), {
    kind: "installed",
    manifest: {
      installFolder: "D:/GOG/Fixture Game",
      executablePath: "D:/GOG/Fixture Game/FixtureGame.exe",
      version: "2.0",
      installedSizeInBytes: 4_096,
      files: [],
    },
  });

  await provider.update({
    objectId: "9",
    title: "Other Game",
    job: job("update"),
  });
  assert.equal(calls[1]?.method, "gog.install");
});

test("a failed native install is returned as an actionable failure", async () => {
  const { provider } = loadProvider({
    install: async () => {
      throw new Error(
        "GOG published no checksum for this build, so GNF refused to install it. Nothing was changed."
      );
    },
  });
  const result = (await provider.install({
    objectId: "9",
    title: "Other Game",
    job: job("install"),
  })) as Record<string, unknown>;
  assert.equal(result.kind, "failed");
  assert.match(String(result.message), /published no checksum/);
});

test("install without a job is refused instead of guessing a folder", async () => {
  const { provider } = loadProvider();
  const result = (await provider.install({
    objectId: "9",
    title: "Other Game",
  })) as Record<string, unknown>;
  assert.equal(result.kind, "message");
  assert.match(String(result.message), /running download job/);
});

test("uninstall reports the removal, and a missing install as a failure", async () => {
  const { provider } = loadProvider();
  const removed = await provider.uninstall({
    objectId: "9",
    job: { jobId: "job-2", destination: "D:/downloads", action: "uninstall" },
  });
  assert.deepEqual(plain(removed), { kind: "uninstalled" });

  const missing = await loadProvider({
    uninstall: async () => ({ removed: false }),
  }).provider.uninstall({
    objectId: "9",
    job: { jobId: "job-3", destination: "D:/downloads", action: "uninstall" },
  });
  assert.equal((missing as Record<string, unknown>).kind, "failed");
});

test("launch uses the installed executable and explains a missing one", async () => {
  const { provider } = loadProvider();
  assert.deepEqual(
    plain(await provider.launch({ executablePath: "D:/GOG/game.exe" })),
    { kind: "launch", executablePath: "D:/GOG/game.exe" }
  );
  const missing = (await provider.launch({})) as Record<string, unknown>;
  assert.equal(missing.kind, "message");
  assert.match(String(missing.message), /not installed yet/);
});
