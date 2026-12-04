import { utilityProcess, type UtilityProcess } from "electron";

export interface PluginHostMessage {
  type:
    | "ready"
    | "log"
    | "invoke"
    | "enumerate-result"
    | "provider-action-result"
    | "save-hook-result"
    | "fatal";
  requestId?: string;
  method?: string;
  params?: unknown;
  ok?: boolean;
  result?: unknown;
  error?: string;
  level?: "info" | "warn" | "error";
  message?: string;
  providers?: string[];
  games?: unknown;
  skipped?: unknown;
  action?: string;
  context?: unknown;
}

export interface PluginHostCallbacks {
  onLog?: (level: "info" | "warn" | "error", message: string) => void;
  invoke: (
    method: string,
    params: unknown,
    signal: AbortSignal
  ) => Promise<unknown>;
}

const START_TIMEOUT_MS = 10_000;
const ENUMERATE_TIMEOUT_MS = 180_000;
// Install/uninstall helpers run in the provider host. They still have a hard
// ceiling so a stuck provider cannot keep a hidden process forever.
const ACTION_TIMEOUT_MS = 300_000;

export class PluginHostClient {
  private child: UtilityProcess | null = null;
  private readyPromise: Promise<string[]> | null = null;
  private pending = new Map<
    string,
    { resolve: (games: unknown) => void; reject: (error: Error) => void }
  >();
  private requestSequence = 0;
  private fatalError: string | null = null;
  private startReject: ((error: Error) => void) | null = null;
  private generation = 0;
  private lifecycle = new AbortController();

  get signal(): AbortSignal {
    return this.lifecycle.signal;
  }

  constructor(
    private readonly hostPath: string,
    private readonly pluginDirectory: string,
    private readonly callbacks: PluginHostCallbacks
  ) {}

  get activeProviders(): string[] {
    return this.providers;
  }

  private providers: string[] = [];

  private getPluginId() {
    return this.pluginDirectory.split(/[\\/]/).pop() ?? this.pluginDirectory;
  }

  start(): Promise<string[]> {
    if (this.readyPromise) return this.readyPromise;
    this.fatalError = null;
    if (this.signal.aborted) this.lifecycle = new AbortController();

    const generation = this.generation;
    this.readyPromise = new Promise<string[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        // A stopped host may have been replaced by a newer generation. Only the
        // generation that owns this timer can stop the current child.
        if (this.generation !== generation) return;
        reject(new Error("plugin/host-start-timeout"));
        this.stop();
      }, START_TIMEOUT_MS);

      let settled = false;
      this.startReject = reject;
      const settle = (error: Error | null, providers?: string[]) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.startReject = null;
        if (error) reject(error);
        else resolve(providers ?? []);
      };

      let child: UtilityProcess;
      try {
        child = utilityProcess.fork(this.hostPath, [this.pluginDirectory], {
          serviceName: `hydra-plugin-${this.getPluginId()}`,
          stdio: "pipe",
          env: {
            ...process.env,
            HYDRA_PLUGIN_HOST: "1",
          },
        });
        this.child = child;
      } catch (error) {
        settle(error instanceof Error ? error : new Error(String(error)));
        return;
      }

      child.stdout?.on("data", (data: Buffer) => {
        this.callbacks.onLog?.(
          "info",
          `[plugin:${this.getPluginId()}] ${data.toString().trim()}`
        );
      });
      child.stderr?.on("data", (data: Buffer) => {
        this.callbacks.onLog?.(
          "warn",
          `[plugin:${this.getPluginId()}] ${data.toString().trim()}`
        );
      });

      child.on("message", (message: unknown) => {
        if (this.child !== child) return;
        this.handleMessage(message as PluginHostMessage, settle);
      });

      child.on("exit", (code) => {
        // A deliberately stopped host can exit after its replacement starts.
        // Only the current child may tear down current state.
        if (this.child !== child) return;
        const error = `plugin/host-exited:${code ?? "unknown"}`;
        this.fatalError = error;
        this.callbacks.onLog?.("error", error);
        this.lifecycle.abort();
        this.rejectPendingRequests(error);
        settle(new Error(error));
        this.child = null;
        this.readyPromise = null;
        this.providers = [];
      });
    });

    return this.readyPromise;
  }

  private handleMessage(
    message: PluginHostMessage,
    settle: (error: Error | null, providers?: string[]) => void
  ) {
    if (!message || typeof message !== "object") return;

    switch (message.type) {
      case "ready":
        this.providers = Array.isArray(message.providers)
          ? message.providers.filter(
              (provider): provider is string => typeof provider === "string"
            )
          : [];
        settle(null, this.providers);
        return;

      case "fatal":
        this.fatalError = message.error ?? "plugin/host-fatal";
        settle(new Error(this.fatalError));
        this.stop();
        return;

      case "log":
        this.callbacks.onLog?.(
          message.level ?? "info",
          `[plugin:${this.getPluginId()}] ${message.message ?? ""}`
        );
        return;

      case "invoke": {
        const requestId = message.requestId;
        if (!requestId) return;
        const signal = this.signal;
        void this.callbacks
          .invoke(message.method ?? "", message.params, signal)
          .then((result) => {
            if (signal.aborted) return;
            this.post({
              type: "invoke-result",
              requestId,
              ok: true,
              result,
            });
          })
          .catch((error: unknown) => {
            if (signal.aborted) return;
            this.post({
              type: "invoke-result",
              requestId,
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        return;
      }

      case "enumerate-result": {
        const request = message.requestId
          ? this.pending.get(message.requestId)
          : undefined;
        if (!request || !message.requestId) return;
        this.pending.delete(message.requestId);
        if (message.ok) {
          request.resolve({ games: message.games, skipped: message.skipped });
        } else
          request.reject(new Error(message.error ?? "plugin/enumerate-failed"));
        return;
      }

      case "provider-action-result": {
        const request = message.requestId
          ? this.pending.get(message.requestId)
          : undefined;
        if (!request || !message.requestId) return;
        this.pending.delete(message.requestId);
        if (message.ok) request.resolve(message.result);
        else
          request.reject(
            new Error(message.error ?? "plugin/provider-action-failed")
          );
        return;
      }

      case "save-hook-result": {
        const request = message.requestId
          ? this.pending.get(message.requestId)
          : undefined;
        if (!request || !message.requestId) return;
        this.pending.delete(message.requestId);
        if (message.ok) request.resolve(message.result);
        else
          request.reject(new Error(message.error ?? "plugin/save-hook-failed"));
        return;
      }
    }
  }

  private post(message: unknown) {
    this.child?.postMessage(message);
  }

  async enumerate(
    providerId: string,
    signal?: AbortSignal,
    mode: "library" | "catalogue" = "library"
  ) {
    if (this.fatalError) throw new Error(this.fatalError);
    if (signal?.aborted) throw new Error("plugin/cancelled");
    await this.start();
    if (signal?.aborted) {
      this.stop();
      throw new Error("plugin/cancelled");
    }

    const requestId = `${this.getPluginId()}:${++this.requestSequence}`;
    return new Promise<{ games: unknown; skipped: unknown }>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(requestId);
          signal?.removeEventListener("abort", cancel);
          // A plugin that never settles is consuming its process; stop it so a
          // stuck provider cannot accumulate runaway CPU or memory.
          this.stop();
          reject(new Error("plugin/enumerate-timeout"));
        }, ENUMERATE_TIMEOUT_MS);

        const cancel = () => {
          clearTimeout(timer);
          this.pending.delete(requestId);
          this.stop();
          reject(new Error("plugin/cancelled"));
        };
        signal?.addEventListener("abort", cancel, { once: true });

        this.pending.set(requestId, {
          resolve: (games) => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", cancel);
            resolve(games as { games: unknown; skipped: unknown });
          },
          reject: (error) => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", cancel);
            reject(error);
          },
        });
        this.post({
          type: "enumerate",
          requestId,
          providerId,
          mode: mode === "catalogue" ? "catalogue" : "library",
        });
      }
    );
  }

  async invokeProviderAction(
    providerId: string,
    action: string,
    context: unknown,
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<unknown> {
    if (this.fatalError) throw new Error(this.fatalError);
    if (options.signal?.aborted) throw new Error("plugin/cancelled");
    await this.start();

    const requestId = `${this.getPluginId()}:action:${++this.requestSequence}`;
    const timeoutMs = options.timeoutMs ?? ACTION_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(requestId);
              this.stop();
              reject(new Error("plugin/provider-action-timeout"));
            }, timeoutMs)
          : null;
      const cancel = () => {
        this.pending.delete(requestId);
        if (timer) clearTimeout(timer);
        reject(new Error("plugin/cancelled"));
      };
      options.signal?.addEventListener("abort", cancel, { once: true });

      this.pending.set(requestId, {
        resolve: (result) => {
          if (timer) clearTimeout(timer);
          options.signal?.removeEventListener("abort", cancel);
          resolve(result);
        },
        reject: (error) => {
          if (timer) clearTimeout(timer);
          options.signal?.removeEventListener("abort", cancel);
          reject(error);
        },
      });
      this.post({
        type: "provider-action",
        requestId,
        providerId,
        action,
        context,
      });
    });
  }

  async invokeSaveHook(
    hook: string,
    context: unknown,
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<unknown> {
    if (this.fatalError) throw new Error(this.fatalError);
    if (options.signal?.aborted) throw new Error("plugin/cancelled");
    await this.start();

    const requestId = `${this.getPluginId()}:hook:${++this.requestSequence}`;
    const timeoutMs = options.timeoutMs ?? ACTION_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(requestId);
              this.stop();
              reject(new Error("plugin/save-hook-timeout"));
            }, timeoutMs)
          : null;
      const cancel = () => {
        this.pending.delete(requestId);
        if (timer) clearTimeout(timer);
        reject(new Error("plugin/cancelled"));
      };
      options.signal?.addEventListener("abort", cancel, { once: true });

      this.pending.set(requestId, {
        resolve: (result) => {
          if (timer) clearTimeout(timer);
          options.signal?.removeEventListener("abort", cancel);
          resolve(result);
        },
        reject: (error) => {
          if (timer) clearTimeout(timer);
          options.signal?.removeEventListener("abort", cancel);
          reject(error);
        },
      });
      this.post({ type: "save-hook", requestId, hook, context });
    });
  }

  private rejectPendingRequests(reason: string) {
    for (const request of this.pending.values()) {
      request.reject(new Error(reason));
    }
    this.pending.clear();
  }

  stop() {
    this.generation += 1;
    this.lifecycle.abort();
    const child = this.child;
    this.child = null;
    this.readyPromise = null;
    this.providers = [];
    this.startReject?.(new Error("plugin/host-stopped"));
    this.startReject = null;
    this.rejectPendingRequests("plugin/host-stopped");
    if (!child) return;
    try {
      child.postMessage({ type: "shutdown" });
    } catch {
      // The host is already gone.
    }
    setTimeout(() => child.kill(), 500);
  }
}
