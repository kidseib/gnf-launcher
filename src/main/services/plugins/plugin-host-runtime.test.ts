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
  ok?: boolean;
  games?: unknown;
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
