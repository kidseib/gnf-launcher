/**
 * Source evaluated inside the plugin vm before the plugin entry point.
 *
 * The three host callbacks are captured by this closure and removed from the
 * context global. Plugin code only ever sees context-native functions and
 * primitives, so there is no host object to climb through to `Function`.
 */
const BOOTSTRAP = String.raw`
((nativeInvoke, nativeRegister, nativeRegisterSave, nativeLog) => {
  "use strict";
  delete globalThis.__hydraInvoke;
  delete globalThis.__hydraRegister;
  delete globalThis.__hydraRegisterSave;
  delete globalThis.__hydraLog;
  const stringify = (value) => {
    try { return JSON.stringify(value === undefined ? null : value); }
    catch { return null; }
  };
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      nativeInvoke(
        method,
        stringify(params),
        (json) => {
          try { resolve(JSON.parse(json)); }
          catch { reject(new Error("plugin/invalid-host-response")); }
        },
        (message) => reject(new Error(String(message)))
      );
    });
  const log = (level) => (...values) => {
    nativeLog(
      level,
      values.map((value) =>
        typeof value === "string" ? value : (stringify(value) ?? String(value))
      ).join(" ")
    );
  };
  const hydra = Object.freeze({
    id: __HYDRA_ID__,
    version: __HYDRA_VERSION__,
    platform: __HYDRA_PLATFORM__,
    arch: __HYDRA_ARCH__,
    registerProvider: (definition) => {
      if (!definition || typeof definition.id !== "string" ||
          typeof definition.enumerate !== "function") {
        throw new Error("plugin/invalid-provider");
      }
      const error = nativeRegister(definition.id, definition);
      if (error) throw new Error(error);
    },
    registerSaveProvider: (definition) => {
      if (!definition || typeof definition.id !== "string" ||
          !definition.hooks || typeof definition.hooks !== "object" ||
          Array.isArray(definition.hooks)) {
        throw new Error("plugin/invalid-save-provider");
      }
      const hooks = {};
      for (const name of Object.keys(definition.hooks)) {
        if (typeof definition.hooks[name] !== "function") continue;
        hooks[name] = definition.hooks[name];
      }
      const error = nativeRegisterSave(definition.id, hooks);
      if (error) throw new Error(error);
    },
    log: log("info"),
    warn: log("warn"),
    error: log("error"),
    http: Object.freeze({
      fetch: (url, init) => call("http.fetch", { url, init }),
    }),
    credentials: Object.freeze({
      get: (key) => call("credentials.get", { key }),
      set: (key, value) => call("credentials.set", { key, value }),
      delete: (key) => call("credentials.delete", { key }),
    }),
    settings: Object.freeze({
      get: () => call("settings.get", {}),
    }),
    storage: Object.freeze({
      get: (key) => call("storage.get", { key }),
      set: (key, value) => call("storage.set", { key, value }),
      delete: (key) => call("storage.delete", { key }),
    }),
    provider: Object.freeze({
      reportProgress: (progress) => call("provider.progress", progress),
      jobs: Object.freeze({
        progress: (jobId, progress) =>
          call("provider.job.progress", { jobId, progress }),
        status: (jobId) => call("provider.job.status", { jobId }),
        download: (jobId, request) =>
          call("provider.job.download", { ...(request || {}), jobId }),
        extract: (jobId, request) =>
          call("provider.job.extract", { ...(request || {}), jobId }),
      }),
    }),
    library: Object.freeze({
      list: () => call("library.list", {}),
    }),
    saves: Object.freeze({
      status: () => call("saves.status", {}),
      overview: (game) => call("saves.overview", { game: game || {} }),
      listBackups: (game) => call("saves.list", { game: game || {} }),
      createBackup: (game, label, options) =>
        call("saves.backup", {
          game,
          label: label ?? null,
          allowWhileRunning: options?.allowWhileRunning === true,
          safety: options?.safety === true,
        }),
      restoreBackup: (game, backupId) =>
        call("saves.restore", { game, backupId }),
      deleteBackup: (game, backupId) =>
        call("saves.delete", { game, backupId }),
      setGameEnabled: (game, enabled) =>
        call("saves.setGameEnabled", { game, enabled: enabled === true }),
      setGamePullBeforeLaunch: (game, value) =>
        call("saves.setGamePullBeforeLaunch", { game, value: value === true }),
      gameSettings: Object.freeze({
        get: (game) => call("saves.gameSettings.get", { game: game || {} }),
        set: (game, settings) =>
          call("saves.gameSettings.set", { game, settings }),
      }),
      folderSuggestions: () => call("saves.folderSuggestions", {}),
      selectFolder: (folderPath) =>
        call("saves.selectFolder", { folderPath }),
    }),
    integrations: Object.freeze({
      recomplauncher: Object.freeze({
        library: (params) =>
          call("integration.recomplauncher.library", params || {}),
      }),
      itch: Object.freeze({
        connected: () => call("integration.itch.connected", {}),
        owned: (params) => call("integration.itch.owned", params || {}),
        library: (params) => call("integration.itch.library", params || {}),
        install: (params) => call("integration.itch.install", params || {}),
        uninstall: (params) =>
          call("integration.itch.uninstall", params || {}),
      }),
      gog: Object.freeze({
        connected: () => call("integration.gog.connected", {}),
        library: (params) => call("integration.gog.library", params || {}),
        install: (params) => call("integration.gog.install", params || {}),
        uninstall: (params) => call("integration.gog.uninstall", params || {}),
      }),
    }),
  });
  Object.defineProperty(globalThis, "hydra", {
    value: hydra,
    writable: false,
    configurable: false,
    enumerable: true,
  });
  Object.defineProperty(globalThis, "console", {
    value: Object.freeze({
      log: hydra.log,
      warn: hydra.warn,
      error: hydra.error,
    }),
    writable: false,
    configurable: false,
    enumerable: true,
  });
})(__hydraInvoke, __hydraRegister, __hydraRegisterSave, __hydraLog);
`;

export const createPluginBootstrap = (
  id: string,
  version: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
) =>
  BOOTSTRAP.replace("__HYDRA_ID__", JSON.stringify(id))
    .replace("__HYDRA_VERSION__", JSON.stringify(version))
    .replace("__HYDRA_PLATFORM__", JSON.stringify(platform))
    .replace("__HYDRA_ARCH__", JSON.stringify(arch));
