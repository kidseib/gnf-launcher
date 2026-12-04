import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { parsePluginManifest } from "../shared/plugins/manifest.js";
import { createPluginBootstrap } from "./services/plugins/plugin-bootstrap.js";
import type {
  PluginProviderEnumeration,
  PluginProviderEnumerationContext,
  PluginProviderGame,
} from "../shared/plugins/types.js";

/**
 * Fixed host entry for a single plugin. Electron starts this file with the
 * plugin directory as argv[2]; the plugin's own code is evaluated below in a
 * context that only exposes a JSON bridge.
 *
 * Only primitives cross the bridge. Host objects/functions are captured inside
 * a bootstrap closure and are not reachable from plugin code, so a plugin
 * cannot climb from an exposed callback to the host `Function` constructor.
 * The utility process remains a separate OS process with its own crash domain;
 * this is defense in depth for a user-installed package, not a claim that a
 * malicious plugin can never consume resources.
 */

type ParentPort = {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
};

const parentPort = (process as unknown as { parentPort?: ParentPort })
  .parentPort;

if (!parentPort) {
  throw new Error("plugin-host/requires-utility-process");
}

const pluginDirectory = process.argv[2] ? path.resolve(process.argv[2]) : null;
if (!pluginDirectory) throw new Error("plugin-host/missing-plugin-directory");

const manifest = parsePluginManifest(
  JSON.parse(
    fs.readFileSync(path.join(pluginDirectory, "manifest.json"), "utf8")
  )
);

const entryPath = path.resolve(pluginDirectory, manifest.entry);
if (!entryPath.startsWith(`${pluginDirectory}${path.sep}`)) {
  throw new Error("plugin-host/entry-outside-package");
}

const send = (message: unknown) => parentPort.postMessage(message);

const pendingInvocations = new Map<
  string,
  { resolve: (json: string) => void; reject: (message: string) => void }
>();
let requestSequence = 0;

/** Called from bootstrap-created context code; arguments are all primitives. */
const nativeInvoke = (
  method: string,
  paramsJson: string,
  resolve: (json: string) => void,
  reject: (message: string) => void
) => {
  try {
    if (typeof method !== "string" || typeof paramsJson !== "string") {
      reject("plugin/invalid-capability-request");
      return;
    }
    if (paramsJson.length > 2 * 1024 * 1024) {
      reject("plugin/capability-request-too-large");
      return;
    }

    const params: unknown = JSON.parse(paramsJson);
    const requestId = `${manifest.id}:${++requestSequence}`;
    pendingInvocations.set(requestId, { resolve, reject });
    send({ type: "invoke", requestId, method, params });
  } catch {
    // Never let a host exception cross into plugin code as a host object.
    try {
      reject("plugin/invalid-capability-request");
    } catch {
      // The plugin supplied a broken callback; the request is dropped.
    }
  }
};

const nativeLog = (level: string, message: string) => {
  try {
    if (!["info", "warn", "error"].includes(level)) return;
    send({
      type: "log",
      level,
      message: String(message).slice(0, 4_000),
    });
  } catch {
    // Logging must never throw a host error into the plugin context.
  }
};

type ProviderActionCallback = (context: unknown) => Promise<unknown>;
type ProviderDefinition = {
  id: string;
  enumerate: (
    context?: PluginProviderEnumerationContext
  ) => Promise<PluginProviderGame[] | PluginProviderEnumeration>;
  refresh?: ProviderActionCallback;
  launch?: ProviderActionCallback;
  install?: ProviderActionCallback;
  update?: ProviderActionCallback;
  uninstall?: ProviderActionCallback;
};
const providers = new Map<string, ProviderDefinition>();

type SaveHookCallback = (context: unknown) => Promise<unknown>;
const saveHooks = new Map<string, SaveHookCallback>();

const nativeRegisterSave = (
  providerId: string,
  hooks: Record<string, unknown>
): string | null => {
  try {
    const declared = manifest.saveProvider;
    if (!declared || declared.id !== providerId) {
      return "plugin/save-provider-not-declared";
    }
    const allowed = new Set<string>(declared.hooks ?? []);
    const registered = new Map<string, SaveHookCallback>();
    for (const [name, callback] of Object.entries(hooks)) {
      if (!allowed.has(name)) {
        return `plugin/save-hook-not-declared:${name}`;
      }
      if (typeof callback !== "function") {
        return `plugin/save-hook-invalid:${name}`;
      }
      registered.set(name, callback as SaveHookCallback);
    }
    for (const [name, callback] of registered) saveHooks.set(name, callback);
    return null;
  } catch {
    return "plugin/invalid-save-provider";
  }
};

const nativeRegister = (
  providerId: string,
  definition: unknown
): string | null => {
  try {
    if (
      typeof providerId !== "string" ||
      typeof definition !== "object" ||
      definition === null ||
      Array.isArray(definition) ||
      typeof (definition as ProviderDefinition).enumerate !== "function"
    ) {
      return "plugin/invalid-provider";
    }
    const declared = manifest.providers?.find(
      (provider) => provider.id === providerId
    );
    if (!declared) return "plugin/provider-not-declared";

    const registered: ProviderDefinition = {
      id: providerId,
      enumerate: (definition as ProviderDefinition)
        .enumerate as ProviderDefinition["enumerate"],
    };
    for (const action of declared.actions ?? []) {
      const callback = (definition as Record<string, unknown>)[action];
      if (typeof callback !== "function") {
        return `plugin/provider-action-missing:${action}`;
      }
      registered[action] = callback as ProviderActionCallback;
    }

    providers.set(providerId, registered);
    return null;
  } catch {
    return "plugin/invalid-provider";
  }
};

const context = vm.createContext(
  {
    __hydraInvoke: nativeInvoke,
    __hydraRegister: nativeRegister,
    __hydraRegisterSave: nativeRegisterSave,
    __hydraLog: nativeLog,
  },
  {
    name: `hydra-plugin:${manifest.id}`,
    codeGeneration: { strings: false, wasm: false },
  }
);

parentPort.on("message", (event) => {
  const message = event.data as
    | {
        type: "invoke-result";
        requestId: string;
        ok: boolean;
        result?: unknown;
        error?: string;
      }
    | {
        type: "enumerate";
        requestId: string;
        providerId: string;
        mode?: "library" | "catalogue";
      }
    | {
        type: "provider-action";
        requestId: string;
        providerId: string;
        action: string;
        context: unknown;
      }
    | {
        type: "save-hook";
        requestId: string;
        hook: string;
        context: unknown;
      }
    | { type: "shutdown" };

  if (message.type === "shutdown") {
    process.exit(0);
  }

  if (message.type === "invoke-result") {
    const request = pendingInvocations.get(message.requestId);
    if (!request) return;
    pendingInvocations.delete(message.requestId);
    if (!message.ok) {
      request.reject(
        String(message.error ?? "plugin/capability-failed").slice(0, 4_000)
      );
      return;
    }
    let serialized: string | null = null;
    try {
      serialized = JSON.stringify(message.result ?? null);
    } catch {
      serialized = null;
    }
    if (serialized === null) {
      request.reject("plugin/host-response-not-serializable");
      return;
    }
    request.resolve(serialized);
    return;
  }

  if (message.type === "provider-action") {
    const provider = providers.get(message.providerId);
    const declared = manifest.providers?.find(
      (entry) => entry.id === message.providerId
    );
    const callback = provider?.[message.action as keyof ProviderDefinition];
    if (
      !provider ||
      !declared?.actions?.includes(
        message.action as (typeof declared.actions)[number]
      ) ||
      typeof callback !== "function" ||
      message.action === "enumerate"
    ) {
      send({
        type: "provider-action-result",
        requestId: message.requestId,
        ok: false,
        error: "plugin/provider-action-not-registered",
      });
      return;
    }

    Promise.resolve()
      .then(() => (callback as ProviderActionCallback)(message.context))
      .then((result) => {
        send({
          type: "provider-action-result",
          requestId: message.requestId,
          ok: true,
          result,
        });
      })
      .catch((error: unknown) => {
        send({
          type: "provider-action-result",
          requestId: message.requestId,
          ok: false,
          error: String(error instanceof Error ? error.message : error).slice(
            0,
            4_000
          ),
        });
      });
    return;
  }

  if (message.type === "save-hook") {
    const declared = manifest.saveProvider;
    const callback = saveHooks.get(message.hook);
    if (
      !declared ||
      !(declared.hooks ?? []).includes(
        message.hook as "pre-launch-pull" | "post-exit-backup"
      ) ||
      typeof callback !== "function"
    ) {
      send({
        type: "save-hook-result",
        requestId: message.requestId,
        ok: false,
        error: "plugin/save-hook-not-registered",
      });
      return;
    }

    Promise.resolve()
      .then(() => callback(message.context))
      .then((result) => {
        send({
          type: "save-hook-result",
          requestId: message.requestId,
          ok: true,
          result,
        });
      })
      .catch((error: unknown) => {
        send({
          type: "save-hook-result",
          requestId: message.requestId,
          ok: false,
          error: String(error instanceof Error ? error.message : error).slice(
            0,
            4_000
          ),
        });
      });
    return;
  }

  if (message.type === "enumerate") {
    const provider = providers.get(message.providerId);
    if (!provider) {
      send({
        type: "enumerate-result",
        requestId: message.requestId,
        ok: false,
        error: "plugin/provider-not-registered",
      });
      return;
    }

    Promise.resolve()
      .then(() =>
        provider.enumerate({
          mode: message.mode === "catalogue" ? "catalogue" : "library",
        })
      )
      .then((result) => {
        const games = Array.isArray(result) ? result : result?.games;
        const skipped = Array.isArray(result) ? 0 : (result?.skipped ?? 0);
        if (
          !Array.isArray(games) ||
          games.length > 20_000 ||
          !Number.isSafeInteger(skipped) ||
          skipped < 0
        ) {
          throw new Error("plugin/provider-invalid-result");
        }
        send({
          type: "enumerate-result",
          requestId: message.requestId,
          ok: true,
          games,
          skipped,
        });
      })
      .catch((error: unknown) => {
        send({
          type: "enumerate-result",
          requestId: message.requestId,
          ok: false,
          error: String(error instanceof Error ? error.message : error).slice(
            0,
            4_000
          ),
        });
      });
  }
});

const bootstrap = createPluginBootstrap(manifest.id, manifest.version);

try {
  new vm.Script(bootstrap, {
    filename: "hydra-plugin-bootstrap.js",
  }).runInContext(context, { timeout: 2_000 });
  const entry = fs.readFileSync(entryPath, "utf8");
  new vm.Script(entry, { filename: entryPath }).runInContext(context, {
    timeout: 2_000,
  });
} catch (error) {
  send({
    type: "fatal",
    error: String(error instanceof Error ? error.message : error).slice(
      0,
      4_000
    ),
  });
  process.exit(1);
}

const declaredProviders = manifest.providers ?? [];
const missingProviders = declaredProviders.filter(
  (provider) => !providers.has(provider.id)
);
if (missingProviders.length > 0) {
  send({
    type: "fatal",
    error: `plugin/providers-not-registered:${missingProviders
      .map((provider) => provider.id)
      .join(",")}`,
  });
  process.exit(1);
}

const declaredHooks = manifest.saveProvider?.hooks ?? [];
const missingHooks = declaredHooks.filter((hook) => !saveHooks.has(hook));
if (manifest.saveProvider && missingHooks.length > 0) {
  send({
    type: "fatal",
    error: `plugin/save-hooks-not-registered:${missingHooks.join(",")}`,
  });
  process.exit(1);
}

send({
  type: "ready",
  providers: declaredProviders.map((provider) => provider.id),
  saveHooks: [...saveHooks.keys()],
});
