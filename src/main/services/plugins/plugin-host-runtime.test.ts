import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

import { createPluginBootstrap } from "./plugin-bootstrap.ts";
import { parsePluginManifest } from "../../../shared/plugins/manifest.ts";

const requireModule = createRequire(import.meta.url);

interface HostMessage {
  type: string;
  requestId?: string;
  providers?: string[];
  saveHooks?: string[];
  ok?: boolean;
  games?: unknown;
  method?: string;
  params?: unknown;
  skipped?: unknown;
  result?: unknown;
  error?: string;
}

const runHost = async (pluginDirectory: string) => {
  const messages: HostMessage[] = [];
  let listener: ((event: { data: unknown }) => void) | null = null;
  const port = {
    on: (_event: "message", callback: (event: { data: unknown }) => void) => {
      listener = callback;
    },
    postMessage: (message: HostMessage) => {
      messages.push(message);
    },
  };

  const processWithPort = process as unknown as {
    parentPort?: typeof port;
    argv: string[];
  };
  const previousPort = processWithPort.parentPort;
  const previousArgv = [...process.argv];
  processWithPort.parentPort = port;
  process.argv = [process.argv[0]!, "plugin-host", pluginDirectory];

  try {
    const filename = path.resolve("src/main/plugin-host.ts");
    const { outputText } = ts.transpileModule(
      fs.readFileSync(filename, "utf8"),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          esModuleInterop: true,
        },
        fileName: filename,
      }
    );
    const exports: Record<string, unknown> = {};
    new Function("exports", "require", "__dirname", outputText)(
      exports,
      (name: string) => {
        if (name === "../shared/plugins/manifest.js") {
          return { parsePluginManifest };
        }
        if (name === "./services/plugins/plugin-bootstrap.js") {
          return { createPluginBootstrap };
        }
        return requireModule(name);
      },
      path.dirname(filename)
    );
    assert.ok(listener, "host did not register a parent message listener");
  } finally {
    processWithPort.parentPort = previousPort;
    process.argv = previousArgv;
  }

  return {
    messages,
    send: (data: unknown) => listener!({ data }),
  };
};

test("runs provider actions through the plugin host harness", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-host-runtime-"));
  try {
    await fsp.writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "org.example.actions",
        name: "Actions",
        version: "1.0.0",
        sdkVersion: 2,
        entry: "index.js",
        permissions: [
          "library:import:itch",
          "provider:launch:itch",
          "provider:install:itch",
          "provider:uninstall:itch",
        ],
        providers: [
          {
            id: "org.example.actions.provider",
            name: "Actions",
            shop: "itch",
            actions: ["launch", "install", "uninstall"],
          },
        ],
      })
    );
    await fsp.writeFile(
      path.join(root, "index.js"),
      `hydra.registerProvider({
        id: "org.example.actions.provider",
        async enumerate() { return []; },
        async launch(context) {
          return { kind: "launch", executablePath: context.executablePath };
        },
        async install() {
          return { kind: "external", url: "itch://install?game_id=7" };
        },
        async uninstall() {
          return { kind: "external", url: "itch://library" };
        }
      });`
    );

    const host = await runHost(root);
    const ready = host.messages.find((message) => message.type === "ready");
    assert.deepEqual(ready?.providers, ["org.example.actions.provider"]);

    host.send({
      type: "enumerate",
      requestId: "enum-1",
      providerId: "org.example.actions.provider",
    });
    host.send({
      type: "provider-action",
      requestId: "action-1",
      providerId: "org.example.actions.provider",
      action: "launch",
      context: { objectId: "7", executablePath: "/games/7/game" },
    });
    host.send({
      type: "provider-action",
      requestId: "action-2",
      providerId: "org.example.actions.provider",
      action: "install",
      context: { objectId: "7" },
    });
    host.send({
      type: "provider-action",
      requestId: "action-3",
      providerId: "org.example.actions.provider",
      action: "uninstall",
      context: { objectId: "7" },
    });

    await new Promise((resolve) => setTimeout(resolve, 50));
    const enumerate = host.messages.find(
      (message) => message.type === "enumerate-result"
    );
    const actions = host.messages.filter(
      (message) => message.type === "provider-action-result"
    );
    assert.equal(enumerate?.ok, true);
    assert.equal((enumerate?.games as unknown[]).length, 0);
    assert.equal(actions.length, 3);
    assert.equal(
      (actions[0]?.result as { executablePath?: string }).executablePath,
      "/games/7/game"
    );
    assert.equal(
      (actions[1]?.result as { url?: string }).url,
      "itch://install?game_id=7"
    );
    assert.equal(
      (actions[2]?.result as { url?: string }).url,
      "itch://library"
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("passes catalogue mode to a provider enumeration", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-plugin-mode-"));
  try {
    await fsp.writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify(
        parsePluginManifest({
          schemaVersion: 1,
          id: "org.example.mode",
          name: "Mode",
          version: "1.0.0",
          sdkVersion: 3,
          entry: "index.js",
          permissions: ["library:import:custom"],
          providers: [
            {
              id: "org.example.mode.provider",
              name: "Mode",
              shop: "custom",
              catalogue: true,
            },
          ],
        })
      )
    );
    await fsp.writeFile(
      path.join(root, "index.js"),
      `hydra.registerProvider({
        id: "org.example.mode.provider",
        async enumerate(context) {
          return { games: [{ objectId: "mode", title: context.mode }], skipped: 0 };
        }
      });`
    );

    const host = await runHost(root);
    host.send({
      type: "enumerate",
      requestId: "mode-enum",
      providerId: "org.example.mode.provider",
      mode: "catalogue",
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const result = host.messages.find(
      (message) => message.type === "enumerate-result"
    );
    assert.equal(result?.ok, true);
    assert.equal(
      (result?.games as Array<{ title?: string }>)[0]?.title,
      "catalogue"
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("runs the shipped RecompLauncher provider through its capability bridge", async () => {
  const host = await runHost(
    path.resolve("resources/plugins/recomplauncher-provider")
  );
  assert.deepEqual(
    host.messages.find((message) => message.type === "ready")?.providers,
    ["gg.gamesnotfound.recomplauncher.library"]
  );

  host.send({
    type: "enumerate",
    requestId: "recomp-enumeration",
    providerId: "gg.gamesnotfound.recomplauncher.library",
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const settingsBridge = host.messages.find(
    (message) => message.type === "invoke" && message.method === "settings.get"
  );
  assert.ok(settingsBridge);
  host.send({
    type: "invoke-result",
    requestId: settingsBridge.requestId,
    ok: true,
    result: { libraryPath: "/custom/recomp" },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const bridge = host.messages.find(
    (message) =>
      message.type === "invoke" &&
      message.method === "integration.recomplauncher.library"
  );
  assert.equal(bridge?.method, "integration.recomplauncher.library");
  assert.deepEqual(bridge?.params, { libraryPath: "/custom/recomp" });
  assert.ok(bridge);
  host.send({
    type: "invoke-result",
    requestId: bridge.requestId,
    ok: true,
    result: {
      games: [
        {
          objectId: "recomplauncher-test",
          title: "Test",
          executablePath: "/games/test/game",
          installFolder: "/games/test",
          coverImageUrl: "https://recompstore.com/media/test.jpg",
          iconUrl: "https://recompstore.com/media/test.png",
          description: "Native port",
          developers: ["Team"],
          tags: ["Mods"],
        },
      ],
      skipped: 1,
    },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const result = host.messages.find(
    (message) => message.type === "enumerate-result"
  );
  assert.equal(result?.ok, true);
  assert.equal(result.skipped, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(result.games)), [
    {
      objectId: "recomplauncher-test",
      legacyObjectId: "recomplauncher-test",
      title: "Test",
      executablePath: "/games/test/game",
      installFolder: "/games/test",
      installed: true,
      coverImageUrl: "https://recompstore.com/media/test.jpg",
      iconUrl: "https://recompstore.com/media/test.png",
      description: "Native port",
      developers: ["Team"],
      tags: ["Mods"],
    },
  ]);
});

test("runs declared save hooks through the plugin host harness", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-host-hooks-"));
  try {
    await fsp.writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "gg.gamesnotfound.sync",
        name: "GNF Sync",
        version: "1.0.0",
        sdkVersion: 4,
        entry: "index.js",
        permissions: ["saves:manage", "saves:hooks"],
        saveProvider: {
          id: "gg.gamesnotfound.sync.provider",
          name: "GNF Sync",
          backend: "folder",
          hooks: ["pre-launch-pull", "post-exit-backup"],
        },
      })
    );
    await fsp.writeFile(
      path.join(root, "index.js"),
      `hydra.registerSaveProvider({
        id: "gg.gamesnotfound.sync.provider",
        hooks: {
          async "pre-launch-pull"(context) {
            return { action: "pulled", objectId: context.objectId };
          },
          async "post-exit-backup"(context) {
            return { action: "backed-up", objectId: context.objectId };
          }
        }
      });`
    );

    const host = await runHost(root);
    const ready = host.messages.find((message) => message.type === "ready");
    assert.deepEqual(ready?.saveHooks, ["pre-launch-pull", "post-exit-backup"]);

    host.send({
      type: "save-hook",
      requestId: "hook-1",
      hook: "pre-launch-pull",
      context: { shop: "custom", objectId: "game-1" },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const result = host.messages.find(
      (message) =>
        message.type === "save-hook-result" && message.requestId === "hook-1"
    );
    assert.equal(result?.ok, true);
    assert.equal(
      JSON.stringify(result?.result),
      JSON.stringify({ action: "pulled", objectId: "game-1" })
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("forwards save bridge calls with host-compatible parameters", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-host-saves-"));
  try {
    await fsp.writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "gg.gamesnotfound.sync",
        name: "GNF Sync",
        version: "1.0.0",
        sdkVersion: 4,
        entry: "index.js",
        permissions: ["saves:manage", "saves:hooks"],
        saveProvider: {
          id: "gg.gamesnotfound.sync.provider",
          name: "GNF Sync",
          backend: "folder",
          hooks: ["post-exit-backup"],
        },
      })
    );
    await fsp.writeFile(
      path.join(root, "index.js"),
      `hydra.registerSaveProvider({
        id: "gg.gamesnotfound.sync.provider",
        hooks: { async "post-exit-backup"() { return { ok: true }; } }
      });
      hydra.saves.overview({ shop: "steam", objectId: "7" })
        .then((result) => hydra.log("info", JSON.stringify(result)));
      hydra.saves.createBackup(
        { shop: "steam", objectId: "7" },
        "After playing",
        { allowWhileRunning: true, safety: true }
      );`
    );

    const host = await runHost(root);
    let invoke = host.messages.find((message) => message.type === "invoke");
    for (let attempt = 0; attempt < 20 && !invoke; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      invoke = host.messages.find((message) => message.type === "invoke");
    }
    assert.equal(invoke?.method, "saves.overview");
    assert.deepEqual(invoke?.params, {
      game: { shop: "steam", objectId: "7" },
    });

    let backup = host.messages.find(
      (message) =>
        message.type === "invoke" && message.method === "saves.backup"
    );
    for (let attempt = 0; attempt < 20 && !backup; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      backup = host.messages.find(
        (message) =>
          message.type === "invoke" && message.method === "saves.backup"
      );
    }
    assert.deepEqual(backup?.params, {
      game: { shop: "steam", objectId: "7" },
      label: "After playing",
      allowWhileRunning: true,
      safety: true,
    });
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("rejects an undeclared save hook", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-host-hooks2-"));
  try {
    await fsp.writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "gg.gamesnotfound.sync",
        name: "GNF Sync",
        version: "1.0.0",
        sdkVersion: 4,
        entry: "index.js",
        permissions: ["saves:manage", "saves:hooks"],
        saveProvider: {
          id: "gg.gamesnotfound.sync.provider",
          name: "GNF Sync",
          backend: "folder",
          hooks: ["post-exit-backup"],
        },
      })
    );
    await fsp.writeFile(
      path.join(root, "index.js"),
      `hydra.registerSaveProvider({
        id: "gg.gamesnotfound.sync.provider",
        hooks: { async "post-exit-backup"() { return { ok: true }; } }
      });`
    );

    const host = await runHost(root);
    host.send({
      type: "save-hook",
      requestId: "hook-2",
      hook: "pre-launch-pull",
      context: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const result = host.messages.find(
      (message) =>
        message.type === "save-hook-result" && message.requestId === "hook-2"
    );
    assert.equal(result?.ok, false);
    assert.match(result?.error ?? "", /save-hook-not-registered/);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
