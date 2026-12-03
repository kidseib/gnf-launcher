import { app, safeStorage } from "electron";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import { gamesSublevel } from "@main/level";
import type { Game } from "@types";
import { logger } from "@main/services/logger";
import { SystemPath } from "@main/services/system-path";
import { SevenZip } from "@main/services/7zip";
import {
  importProviderGames,
  type ProviderGame,
} from "@main/services/providers/provider-contract";

import {
  normalizePluginSettings,
  resolvePluginSettings,
} from "../../../shared/plugins/settings.js";
import type {
  InstalledPlugin,
  PluginManifest,
  PluginPermission,
  PluginProviderGame,
  PluginProviderImportResult,
  PluginRepositoryInstallOptions,
  PluginRepositorySource,
  PluginSettingValue,
} from "../../../shared/plugins/types.js";

import { PluginHostClient } from "./plugin-host-client.js";
import { PluginRepositoryService } from "./plugin-repository.js";
import {
  readPluginSignatureKeyId,
  readTrustedPluginKeys,
  validateTrustedPluginKey,
  verifyPluginPackage,
} from "./plugin-signature.js";
import { PluginStore, computePluginDigest } from "./plugin-store.js";

const MAX_ARCHIVE_FILES = 2_000;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_HTTP_REQUEST_BYTES = 1024 * 1024;
const MAX_STORAGE_VALUE_BYTES = 64 * 1024;
const CREDENTIAL_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;
const PLUGIN_SETTINGS_STORAGE_KEY = "plugin-settings";

interface PluginServiceOptions {
  baseDirectory?: string;
  hostPath?: string;
  repositoryService?: PluginRepositoryService;
  currentVersion?: string;
  store?: PluginStore;
}

interface CapabilityRequest {
  url?: unknown;
  init?: unknown;
  key?: unknown;
  value?: unknown;
}

const isSafeHttpUrl = (raw: unknown): URL => {
  if (typeof raw !== "string" || raw.length > 2048) {
    throw new Error("plugin/invalid-url");
  }
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("plugin/https-required");
  }
  return url;
};

const validateProviderGames = (
  value: unknown,
  shop: ProviderGame["shop"]
): ProviderGame[] => {
  if (!Array.isArray(value)) throw new Error("plugin/invalid-provider-result");
  if (value.length > 20_000)
    throw new Error("plugin/provider-result-too-large");

  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("plugin/invalid-provider-game");
    }
    const game = entry as PluginProviderGame;
    if (
      typeof game.objectId !== "string" ||
      game.objectId.trim().length === 0 ||
      game.objectId.length > 200 ||
      typeof game.title !== "string" ||
      game.title.trim().length === 0 ||
      game.title.length > 500
    ) {
      throw new Error("plugin/invalid-provider-game");
    }

    const optionalUrl = (url: string | null | undefined, field: string) => {
      if (url == null || url === "") return null;
      if (typeof url !== "string" || url.length > 2048) {
        throw new Error(`plugin/invalid-provider-${field}`);
      }
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          throw new Error("unsupported");
        }
        return parsed.toString();
      } catch {
        throw new Error(`plugin/invalid-provider-${field}`);
      }
    };

    return {
      shop,
      objectId: game.objectId.trim(),
      title: game.title.trim(),
      iconUrl: optionalUrl(game.iconUrl, "icon"),
      coverImageUrl: optionalUrl(game.coverImageUrl, "cover"),
      executablePath:
        typeof game.executablePath === "string" && game.executablePath.trim()
          ? game.executablePath.trim()
          : null,
      installFolder:
        typeof game.installFolder === "string" && game.installFolder.trim()
          ? game.installFolder.trim()
          : null,
      installedSizeInBytes:
        typeof game.installedSizeInBytes === "number" &&
        Number.isFinite(game.installedSizeInBytes) &&
        game.installedSizeInBytes >= 0
          ? game.installedSizeInBytes
          : null,
      installRecordId:
        typeof game.installRecordId === "string" && game.installRecordId.trim()
          ? game.installRecordId.trim()
          : null,
      updateAvailable: game.updateAvailable === true,
    };
  });
};

export class PluginService {
  private readonly store: PluginStore;
  private readonly hostPath: string;
  private readonly baseDirectory: string;
  private readonly repositories: PluginRepositoryService;
  private hosts = new Map<string, PluginHostClient>();
  private hostFailureCounts = new Map<string, number>();
  private initialized = false;

  constructor(options: PluginServiceOptions = {}) {
    this.baseDirectory =
      options.baseDirectory ??
      path.join(SystemPath.getPath("userData"), "plugins");
    this.store = options.store ?? new PluginStore(this.baseDirectory);
    // electron-vite emits both main entries side by side in out/main.
    this.hostPath = options.hostPath ?? path.join(__dirname, "plugin-host.js");
    this.repositories =
      options.repositoryService ??
      new PluginRepositoryService({
        baseDirectory: this.baseDirectory,
        currentVersion: options.currentVersion ?? app.getVersion(),
        listInstalled: () => this.list(),
        installPackage: (packagePath, installOptions) =>
          this.installFromPath(packagePath, installOptions),
      });
  }

  async initialize() {
    if (this.initialized) return;
    this.initialized = true;
    await this.store.cleanupStaging();
    await this.reconcilePublisherBindings();
  }

  private async publisherKeyIdFor(
    plugin: InstalledPlugin
  ): Promise<string | null> {
    return (
      plugin.publisherKeyId ??
      (await readPluginSignatureKeyId(plugin.directory))
    );
  }

  /**
   * One reconciliation path owns publisher trust for every verified install.
   * It recovers `publisherKeyId` for packages installed before mi.15 and
   * disables any package whose key is missing from trusted-keys.json, even
   * when the file was edited by hand outside Settings.
   */
  private async reconcilePublisherBindings() {
    const [plugins, trustedKeys] = await Promise.all([
      this.store.list(),
      readTrustedPluginKeys(this.trustedKeysPath),
    ]);

    for (const plugin of plugins) {
      if (plugin.trust !== "verified") continue;
      const keyId = await this.publisherKeyIdFor(plugin);
      if (!keyId) {
        if (plugin.enabled) {
          await this.store.setEnabled(plugin.manifest.id, false);
          this.stopHost(plugin.manifest.id);
          logger.warn(
            `[plugins] disabled ${plugin.manifest.id}: publisher binding is missing`
          );
        }
        continue;
      }
      if (!plugin.publisherKeyId) {
        await this.store.setPublisherKeyId(plugin.manifest.id, keyId);
      }
      if (plugin.enabled && !trustedKeys[keyId]) {
        await this.store.setEnabled(plugin.manifest.id, false);
        this.stopHost(plugin.manifest.id);
        logger.warn(
          `[plugins] disabled ${plugin.manifest.id}: publisher key ${keyId} is not trusted`
        );
      }
    }
  }

  async list(): Promise<InstalledPlugin[]> {
    await this.initialize();
    const plugins = await this.store.list();
    return Promise.all(
      plugins.map(async (plugin) => {
        const host = this.hosts.get(plugin.manifest.id);
        return {
          ...plugin,
          activeProviders: host?.activeProviders ?? [],
          settings: await this.readPluginSettings(plugin.manifest),
        };
      })
    );
  }

  async setSettings(
    pluginId: string,
    input: unknown
  ): Promise<Record<string, PluginSettingValue>> {
    const plugin = await this.store.get(pluginId);
    if (!plugin) throw new Error("plugin/not-installed");
    const definitions = plugin.manifest.settings ?? [];
    if (definitions.length === 0) throw new Error("plugin/no-settings");
    if (!plugin.manifest.permissions.includes("ui:settings-panel")) {
      throw new Error("plugin/permission-denied");
    }

    const values = normalizePluginSettings(definitions, input);
    const data = await this.readStorageFile(pluginId);
    data[PLUGIN_SETTINGS_STORAGE_KEY] = values;
    await this.writeStorageFile(pluginId, data);
    // A running host may have read settings at startup. Restart it lazily so
    // the next provider import observes the new values.
    this.stopHost(pluginId);
    return values;
  }

  private async readPluginSettings(
    manifest: PluginManifest
  ): Promise<Record<string, PluginSettingValue>> {
    const definitions = manifest.settings ?? [];
    if (definitions.length === 0) return {};
    const data = await this.readStorageFile(manifest.id);
    return resolvePluginSettings(
      definitions,
      data[PLUGIN_SETTINGS_STORAGE_KEY]
    );
  }

  async isUnsignedAllowed(): Promise<boolean> {
    return (await this.store.readRegistry()).allowUnsigned;
  }

  private get trustedKeysPath() {
    return path.join(this.baseDirectory, "trusted-keys.json");
  }

  async listTrustedPluginKeys(): Promise<string[]> {
    const keys = await readTrustedPluginKeys(this.trustedKeysPath);
    return Object.keys(keys).sort();
  }

  async addTrustedPluginKey(
    keyId: string,
    publicKey: string
  ): Promise<string[]> {
    if (
      typeof keyId !== "string" ||
      !CREDENTIAL_KEY_PATTERN.test(keyId) ||
      keyId.length > 120
    ) {
      throw new Error("plugin/trusted-key-id-invalid");
    }
    const normalized = validateTrustedPluginKey(publicKey);
    const keys = await readTrustedPluginKeys(this.trustedKeysPath);
    keys[keyId] = normalized;
    await this.writeTrustedPluginKeys(keys);
    return Object.keys(keys).sort();
  }

  async removeTrustedPluginKey(keyId: string): Promise<string[]> {
    await this.initialize();
    const keys = await readTrustedPluginKeys(this.trustedKeysPath);
    if (keys[keyId]) {
      delete keys[keyId];
      await this.writeTrustedPluginKeys(keys);
    }

    // Removing a publisher key revokes it for installed packages too. They stay
    // on disk so the user can re-trust the key or explicitly uninstall them,
    // but they must not keep running with revoked authority.
    const installed = await this.store.list();
    for (const plugin of installed) {
      if (
        plugin.trust === "verified" &&
        plugin.publisherKeyId === keyId &&
        plugin.enabled
      ) {
        await this.store.setEnabled(plugin.manifest.id, false);
        this.stopHost(plugin.manifest.id);
        logger.warn(
          `[plugins] disabled ${plugin.manifest.id}: publisher key ${keyId} was removed`
        );
      }
    }

    return Object.keys(keys).sort();
  }

  private async writeTrustedPluginKeys(
    keys: Record<string, string>
  ): Promise<void> {
    await fsp.mkdir(this.baseDirectory, { recursive: true });
    const target = this.trustedKeysPath;
    const temporary = `${target}.${Date.now()}.tmp`;
    await fsp.writeFile(temporary, `${JSON.stringify(keys, null, 2)}\n`, {
      mode: 0o600,
    });
    await fsp.rename(temporary, target);
  }

  async setAllowUnsigned(value: boolean) {
    await this.store.setAllowUnsigned(value);
  }

  async installFromPath(
    packagePath: string,
    options: {
      expectedManifest?: PluginRepositoryInstallOptions;
      requireVerified?: boolean;
    } = {}
  ): Promise<InstalledPlugin> {
    await this.initialize();
    const stats = await fsp.stat(packagePath);
    let temporaryDirectory: string | null = null;

    try {
      let sourceDirectory = packagePath;
      if (stats.isFile()) {
        await fsp.mkdir(this.baseDirectory, { recursive: true });
        temporaryDirectory = await fsp.mkdtemp(
          path.join(this.baseDirectory, "incoming-")
        );
        const entries = await SevenZip.listEntries(packagePath);
        if (
          entries.length > MAX_ARCHIVE_FILES ||
          entries.reduce((total, entry) => total + entry.size, 0) >
            MAX_ARCHIVE_BYTES
        ) {
          throw new Error("plugin/package-too-large");
        }
        await SevenZip.extractFile({
          filePath: packagePath,
          outputPath: temporaryDirectory,
        });
        sourceDirectory = await this.findPackageRoot(temporaryDirectory);
      } else if (!stats.isDirectory()) {
        throw new Error("plugin/package-not-supported");
      }

      const manifest = await this.store.readManifest(sourceDirectory);
      if (options.expectedManifest) {
        const expected = options.expectedManifest;
        const permissionsMatch =
          expected.permissions.length === manifest.permissions.length &&
          expected.permissions.every((permission) =>
            manifest.permissions.includes(permission)
          );
        if (
          manifest.id !== expected.id ||
          manifest.version !== expected.version ||
          manifest.sdkVersion !== expected.sdkVersion ||
          !permissionsMatch
        ) {
          throw new Error("plugin/repository-manifest-mismatch");
        }
      }
      const digest = await computePluginDigest(sourceDirectory);
      const trustedKeys = await readTrustedPluginKeys(
        path.join(this.baseDirectory, "trusted-keys.json")
      );
      let trust: InstalledPlugin["trust"] = "unsigned";
      let publisherKeyId: string | null = null;
      try {
        ({ trust, keyId: publisherKeyId } = await verifyPluginPackage(
          sourceDirectory,
          digest,
          trustedKeys
        ));
      } catch (error) {
        if (error instanceof Error) throw error;
        throw new Error("plugin/signature-invalid");
      }

      if (options.requireVerified && trust !== "verified") {
        throw new Error("plugin/repository-signature-required");
      }
      if (trust === "unsigned" && !(await this.isUnsignedAllowed())) {
        throw new Error("plugin/unsigned-not-allowed");
      }
      if (trust !== "verified") publisherKeyId = null;

      // A verified publisher owns its plugin id. A different key must not be
      // able to take over an existing install through an update or a repository
      // change; removing and reinstalling is the explicit escape hatch.
      const existing = await this.store.get(manifest.id);
      if (
        existing?.publisherKeyId &&
        existing.publisherKeyId !== publisherKeyId
      ) {
        throw new Error("plugin/publisher-mismatch");
      }

      const installed = await this.store.installFromDirectory(sourceDirectory, {
        trust,
        publisherKeyId,
      });
      // The package files were replaced. Never let the next import reuse a
      // host that still has the old code and manifest permissions in memory.
      this.stopHost(installed.manifest.id);
      return installed;
    } finally {
      if (temporaryDirectory) {
        await fsp.rm(temporaryDirectory, { recursive: true, force: true });
      }
    }
  }

  private async findPackageRoot(extracted: string): Promise<string> {
    const manifestAtRoot = path.join(extracted, "manifest.json");
    if (fs.existsSync(manifestAtRoot)) return extracted;

    const entries = (
      await fsp.readdir(extracted, { withFileTypes: true })
    ).filter((entry) => entry.isDirectory());
    if (entries.length === 1) {
      const nested = path.join(extracted, entries[0]!.name);
      if (fs.existsSync(path.join(nested, "manifest.json"))) return nested;
    }

    throw new Error("plugin/manifest-not-found");
  }

  async uninstall(pluginId: string) {
    this.stopHost(pluginId);
    await this.store.uninstall(pluginId);
    // Credentials and schema settings belong to the plugin, not to the game
    // library. Remove them with the code so a reinstall starts clean.
    await Promise.all([
      fsp.rm(this.storagePath(pluginId), { force: true }),
      fsp.rm(this.credentialsPath(pluginId), { force: true }),
    ]);
  }

  async listRepositories(): Promise<PluginRepositorySource[]> {
    await this.initialize();
    return this.repositories.listRepositories();
  }

  async addRepository(url: string): Promise<PluginRepositorySource[]> {
    await this.initialize();
    return this.repositories.addRepository(url);
  }

  async removeRepository(url: string): Promise<PluginRepositorySource[]> {
    await this.initialize();
    return this.repositories.removeRepository(url);
  }

  async refreshRepositories(): Promise<PluginRepositorySource[]> {
    await this.initialize();
    return this.repositories.refreshRepositories();
  }

  async installFromRepository(
    repositoryUrl: string,
    pluginId: string,
    approvedPermissions: readonly string[],
    approvedEntry: { version: string; sha256: string }
  ): Promise<InstalledPlugin> {
    await this.initialize();
    return this.repositories.install(
      repositoryUrl,
      pluginId,
      approvedPermissions,
      approvedEntry
    );
  }

  async setEnabled(pluginId: string, enabled: boolean) {
    await this.initialize();
    if (enabled) {
      const plugin = await this.store.get(pluginId);
      if (!plugin) throw new Error("plugin/not-installed");
      if (plugin.trust === "verified") {
        const keyId =
          plugin.publisherKeyId ??
          (await readPluginSignatureKeyId(plugin.directory));
        if (!keyId) throw new Error("plugin/publisher-key-missing");
        const trustedKeys = await readTrustedPluginKeys(this.trustedKeysPath);
        if (!trustedKeys[keyId]) {
          throw new Error("plugin/publisher-key-revoked");
        }
      }
    } else {
      this.stopHost(pluginId);
    }
    await this.store.setEnabled(pluginId, enabled);
  }

  async rollback(pluginId: string): Promise<InstalledPlugin> {
    this.stopHost(pluginId);
    return this.store.rollback(pluginId);
  }

  async importProvider(
    pluginId: string,
    providerId: string
  ): Promise<PluginProviderImportResult> {
    await this.initialize();
    const plugin = await this.store.get(pluginId);
    if (!plugin) throw new Error("plugin/not-installed");
    if (!plugin.enabled) throw new Error("plugin/disabled");
    if (plugin.trust === "verified") {
      const keyId = await this.publisherKeyIdFor(plugin);
      const trustedKeys = await readTrustedPluginKeys(this.trustedKeysPath);
      if (!keyId || !trustedKeys[keyId]) {
        await this.store.setEnabled(pluginId, false);
        this.stopHost(pluginId);
        throw new Error(
          keyId
            ? "plugin/publisher-key-revoked"
            : "plugin/publisher-key-missing"
        );
      }
    }
    const provider = plugin.manifest.providers?.find(
      (entry) => entry.id === providerId
    );
    if (!provider) throw new Error("plugin/provider-not-declared");
    if (
      !plugin.manifest.permissions.includes(
        `library:import:${provider.shop}` as PluginPermission
      )
    ) {
      throw new Error("plugin/permission-denied");
    }

    const host = this.getHost(plugin);
    let rawGames: unknown;
    try {
      rawGames = await host.enumerate(providerId);
      this.hostFailureCounts.delete(pluginId);
    } catch (error) {
      await this.recordHostFailure(pluginId, error);
      throw error;
    }
    const games = validateProviderGames(rawGames, provider.shop);
    const existing = (await gamesSublevel.iterator().all()) as Array<
      [string, Game]
    >;
    const result = await importProviderGames({
      providerId: provider.id,
      games,
      store: {
        existingEntries: async () => existing,
        put: async (key, game) => {
          await gamesSublevel.put(key, game);
        },
        del: async (key) => {
          await gamesSublevel.del(key);
        },
      },
    });

    return {
      pluginId,
      ...result,
    };
  }

  /**
   * A plugin that repeatedly crashes, hangs or fails to start is moved to
   * safe mode by disabling it instead of letting every import spawn a broken
   * process again. Data stays intact; the user can re-enable after an update.
   */
  private async recordHostFailure(pluginId: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      !/plugin\/(host-exited|host-start-timeout|host-fatal|enumerate-timeout)/.test(
        message
      )
    ) {
      return;
    }
    const failures = (this.hostFailureCounts.get(pluginId) ?? 0) + 1;
    this.hostFailureCounts.set(pluginId, failures);
    if (failures < 3) return;

    this.hostFailureCounts.delete(pluginId);
    this.stopHost(pluginId);
    await this.store.setEnabled(pluginId, false).catch(() => {});
    logger.warn(
      `[plugins] ${pluginId} was disabled after ${failures} consecutive host failures (${message})`
    );
  }

  private getHost(plugin: InstalledPlugin): PluginHostClient {
    const existing = this.hosts.get(plugin.manifest.id);
    if (existing) return existing;

    const host = new PluginHostClient(this.hostPath, plugin.directory, {
      onLog: (level, message) => {
        const text = `[plugins] ${message}`;
        if (level === "error") logger.error(text);
        else if (level === "warn") logger.warn(text);
        else logger.info(text);
      },
      invoke: (method, params) =>
        this.invokeCapability(plugin.manifest, method, params),
    });
    this.hosts.set(plugin.manifest.id, host);
    return host;
  }

  private stopHost(pluginId: string) {
    const host = this.hosts.get(pluginId);
    if (!host) return;
    host.stop();
    this.hosts.delete(pluginId);
  }

  async shutdown() {
    for (const host of this.hosts.values()) host.stop();
    this.hosts.clear();
  }

  private hasPermission(
    manifest: PluginManifest,
    permission: PluginPermission
  ): boolean {
    return manifest.permissions.includes(permission);
  }

  private async invokeCapability(
    manifest: PluginManifest,
    method: string,
    rawParams: unknown
  ): Promise<unknown> {
    const params = (
      rawParams && typeof rawParams === "object" ? rawParams : {}
    ) as CapabilityRequest;

    switch (method) {
      case "http.fetch":
        return this.fetchForPlugin(manifest, params);
      case "settings.get":
        return this.readPluginSettings(manifest);
      case "storage.get":
        return this.readPluginStorage(manifest.id, params.key);
      case "storage.set":
        return this.writePluginStorage(manifest.id, params.key, params.value);
      case "storage.delete":
        return this.deletePluginStorage(manifest.id, params.key);
      case "credentials.get":
        return this.readCredential(manifest, params.key);
      case "credentials.set":
        return this.writeCredential(manifest, params.key, params.value);
      case "credentials.delete":
        return this.deleteCredential(manifest, params.key);
      case "library.list":
        return this.listLibraryForPlugin(manifest);
      default:
        throw new Error("plugin/capability-not-allowed");
    }
  }

  private async fetchForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest
  ) {
    const url = isSafeHttpUrl(params.url);
    if (
      !this.hasPermission(
        manifest,
        `network:https:${url.hostname}` as PluginPermission
      )
    ) {
      throw new Error("plugin/network-permission-denied");
    }

    const init =
      params.init && typeof params.init === "object"
        ? (params.init as {
            method?: unknown;
            headers?: unknown;
            body?: unknown;
          })
        : {};
    const method =
      typeof init.method === "string" ? init.method.toUpperCase() : "GET";
    if (method !== "GET" && method !== "POST") {
      throw new Error("plugin/http-method-not-allowed");
    }

    const headers: Record<string, string> = {};
    if (init.headers && typeof init.headers === "object") {
      for (const [name, value] of Object.entries(init.headers)) {
        if (
          !["accept", "content-type", "authorization", "user-agent"].includes(
            name.toLowerCase()
          ) ||
          typeof value !== "string"
        ) {
          throw new Error("plugin/http-header-not-allowed");
        }
        headers[name] = value;
      }
    }

    let body: string | undefined;
    if (init.body !== undefined) {
      if (
        typeof init.body !== "string" ||
        Buffer.byteLength(init.body) > MAX_HTTP_REQUEST_BYTES
      ) {
        throw new Error("plugin/http-body-not-allowed");
      }
      body = init.body;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(url, {
        method,
        headers,
        body,
        redirect: "error",
        signal: controller.signal,
      });
      const contentLength = Number(response.headers.get("content-length"));
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_HTTP_RESPONSE_BYTES
      ) {
        throw new Error("plugin/http-response-too-large");
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength > MAX_HTTP_RESPONSE_BYTES) {
        throw new Error("plugin/http-response-too-large");
      }

      return {
        status: response.status,
        contentType: response.headers.get("content-type"),
        body: buffer.toString("utf8"),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private storagePath(pluginId: string) {
    return path.join(this.baseDirectory, "data", `${pluginId}.json`);
  }

  private async readStorageFile(
    pluginId: string
  ): Promise<Record<string, unknown>> {
    try {
      const parsed = JSON.parse(
        await fsp.readFile(this.storagePath(pluginId), "utf8")
      ) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private async writeStorageFile(
    pluginId: string,
    data: Record<string, unknown>
  ) {
    const target = this.storagePath(pluginId);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.tmp`;
    await fsp.writeFile(temporary, JSON.stringify(data));
    await fsp.rename(temporary, target);
  }

  private validateStorageKey(raw: unknown): string {
    if (typeof raw !== "string" || !CREDENTIAL_KEY_PATTERN.test(raw)) {
      throw new Error("plugin/invalid-storage-key");
    }
    if (raw === PLUGIN_SETTINGS_STORAGE_KEY) {
      throw new Error("plugin/storage-key-reserved");
    }
    return raw;
  }

  private async readPluginStorage(pluginId: string, rawKey: unknown) {
    const key = this.validateStorageKey(rawKey);
    return (await this.readStorageFile(pluginId))[key] ?? null;
  }

  private async writePluginStorage(
    pluginId: string,
    rawKey: unknown,
    value: unknown
  ) {
    const key = this.validateStorageKey(rawKey);
    if (Buffer.byteLength(JSON.stringify(value)) > MAX_STORAGE_VALUE_BYTES) {
      throw new Error("plugin/storage-value-too-large");
    }
    const data = await this.readStorageFile(pluginId);
    data[key] = value;
    await this.writeStorageFile(pluginId, data);
  }

  private async deletePluginStorage(pluginId: string, rawKey: unknown) {
    const key = this.validateStorageKey(rawKey);
    const data = await this.readStorageFile(pluginId);
    delete data[key];
    await this.writeStorageFile(pluginId, data);
  }

  private credentialsPath(pluginId: string) {
    return path.join(this.baseDirectory, "credentials", `${pluginId}.json`);
  }

  private async readCredentialStore(
    pluginId: string
  ): Promise<Record<string, string>> {
    try {
      const parsed = JSON.parse(
        await fsp.readFile(this.credentialsPath(pluginId), "utf8")
      ) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, string>)
        : {};
    } catch {
      return {};
    }
  }

  private async writeCredentialStore(
    pluginId: string,
    values: Record<string, string>
  ) {
    const target = this.credentialsPath(pluginId);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.tmp`;
    await fsp.writeFile(temporary, JSON.stringify(values));
    await fsp.rename(temporary, target);
  }

  private assertCredentialAccess(manifest: PluginManifest) {
    if (!this.hasPermission(manifest, "credentials:own")) {
      throw new Error("plugin/permission-denied");
    }
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("plugin/secure-storage-unavailable");
    }
  }

  private async readCredential(
    manifest: PluginManifest,
    rawKey: unknown
  ): Promise<string | null> {
    this.assertCredentialAccess(manifest);
    const key = this.validateStorageKey(rawKey);
    const encrypted = (await this.readCredentialStore(manifest.id))[key];
    if (!encrypted) return null;
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
    } catch {
      throw new Error("plugin/credential-decryption-failed");
    }
  }

  private async writeCredential(
    manifest: PluginManifest,
    rawKey: unknown,
    value: unknown
  ): Promise<void> {
    this.assertCredentialAccess(manifest);
    const key = this.validateStorageKey(rawKey);
    if (typeof value !== "string" || Buffer.byteLength(value) > 32 * 1024) {
      throw new Error("plugin/invalid-credential");
    }
    const store = await this.readCredentialStore(manifest.id);
    store[key] = safeStorage.encryptString(value).toString("base64");
    await this.writeCredentialStore(manifest.id, store);
  }

  private async deleteCredential(
    manifest: PluginManifest,
    rawKey: unknown
  ): Promise<void> {
    this.assertCredentialAccess(manifest);
    const key = this.validateStorageKey(rawKey);
    const store = await this.readCredentialStore(manifest.id);
    delete store[key];
    await this.writeCredentialStore(manifest.id, store);
  }

  private async listLibraryForPlugin(manifest: PluginManifest) {
    if (!this.hasPermission(manifest, "library:read")) {
      throw new Error("plugin/permission-denied");
    }
    const games = await gamesSublevel.iterator().all();
    return games
      .filter(([, game]) => !game.isDeleted)
      .slice(0, 20_000)
      .map(([id, game]) => ({
        id,
        shop: game.shop,
        objectId: game.objectId,
        title: game.title,
        favorite: Boolean(game.favorite),
      }));
  }
}

export const pluginService = new PluginService();
