import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { parsePluginManifest } from "../../../shared/plugins/manifest.ts";

const pluginRoot = path.resolve("resources/plugins/itch-provider");
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

type Provider = {
  id: string;
  enumerate: () => Promise<unknown>;
  launch: (context: Record<string, unknown>) => Promise<unknown>;
  install: (context: Record<string, unknown>) => Promise<unknown>;
  uninstall: () => Promise<unknown>;
};

const loadProvider = () => {
  let provider: Provider | null = null;
  const warnings: string[] = [];
  const calls: Array<{ method: string; params: unknown }> = [];
  const context = vm.createContext({
    hydra: {
      credentials: {
        get: async (key: string) => {
          calls.push({ method: "credentials.get", params: key });
          return "api-key";
        },
      },
      integrations: {
        itch: {
          library: async (params: unknown) => {
            calls.push({ method: "integration.itch.library", params });
            return {
              games: [
                { id: 11, title: "Installed game", coverUrl: "https://img/11" },
                { id: 12, title: "Not installed", coverUrl: null },
              ],
              caves: [
                {
                  caveId: "cave-11",
                  gameId: 11,
                  installFolder: "/games/eleven",
                  installedSizeInBytes: 2048,
                },
              ],
              updatedCaveIds: ["cave-11"],
              executables: { "11": "/games/eleven/game" },
              warnings: ["install-state warning"],
            };
          },
        },
      },
      registerProvider: (definition: Provider) => {
        provider = definition;
      },
      warn: (message: string) => warnings.push(message),
    },
  });
  new vm.Script(
    fs.readFileSync(path.join(pluginRoot, "index.js"), "utf8")
  ).runInContext(context);
  assert.ok(provider);
  return { provider: provider as Provider, calls, warnings };
};

test("bundled itch manifest declares the reviewable capabilities", () => {
  const manifest = parsePluginManifest(
    JSON.parse(fs.readFileSync(path.join(pluginRoot, "manifest.json"), "utf8"))
  );
  assert.equal(manifest.id, "org.hydra.itch");
  assert.equal(manifest.sdkVersion, 2);
  assert.deepEqual(manifest.providers?.[0]?.actions, [
    "launch",
    "install",
    "uninstall",
  ]);
  assert.equal(manifest.providers?.[0]?.refreshIntervalMinutes, 360);
  assert.ok(manifest.permissions.includes("integration:itch"));
  assert.ok(manifest.permissions.includes("background:refresh"));
});

test("bundled provider maps the host snapshot without filesystem access", async () => {
  const { provider, calls, warnings } = loadProvider();
  const games = (await provider.enumerate()) as Array<Record<string, unknown>>;

  assert.deepEqual(calls[0], {
    method: "credentials.get",
    params: "itch-api-key",
  });
  assert.deepEqual(plain(calls[1]), {
    method: "integration.itch.library",
    params: { apiKey: "api-key" },
  });
  assert.deepEqual(warnings, ["install-state warning"]);
  assert.deepEqual(plain(games), [
    {
      objectId: "11",
      title: "Installed game",
      coverImageUrl: "https://img/11",
      executablePath: "/games/eleven/game",
      installFolder: "/games/eleven",
      installedSizeInBytes: 2048,
      installRecordId: "cave-11",
      installed: true,
      updateAvailable: true,
    },
    {
      objectId: "12",
      title: "Not installed",
      coverImageUrl: null,
      executablePath: null,
      installFolder: null,
      installedSizeInBytes: null,
      installRecordId: null,
      installed: false,
      updateAvailable: false,
    },
  ]);
});

test("bundled provider launches only installed games and delegates installs", async () => {
  const { provider } = loadProvider();
  assert.deepEqual(
    plain(
      await provider.launch({
        objectId: "11",
        executablePath: "/games/eleven/game",
        installFolder: "/games/eleven",
      })
    ),
    { kind: "launch", executablePath: "/games/eleven/game" }
  );
  assert.deepEqual(
    plain(await provider.launch({ objectId: "12", executablePath: null })),
    {
      kind: "external",
      url: "itch://install?game_id=12&launch",
    }
  );
  assert.deepEqual(plain(await provider.install({ objectId: "12" })), {
    kind: "external",
    url: "itch://install?game_id=12&launch",
  });
  assert.deepEqual(plain(await provider.uninstall()), {
    kind: "external",
    url: "itch://library",
  });
});
