import { app, safeStorage, shell } from "electron";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

import { gamesSublevel, levelKeys } from "@main/level";
import { BRAND } from "@main/branding";
import type { Game, GameShop } from "@types";
import { logger } from "@main/services/logger";
import { SystemPath } from "@main/services/system-path";
import { WindowManager } from "@main/services/window-manager";
import { SevenZip } from "@main/services/7zip";
import {
  importProviderGames,
  type ProviderGame,
} from "@main/services/providers/provider-contract";

import {
  normalizePluginSettings,
  resolvePluginSettings,
} from "../../../shared/plugins/settings.js";
import {
  getPluginProviderCredential,
  getShopIntegrationOwnership,
} from "../../../shared/plugins/integrations.js";
import {
  comparePluginVersions,
  parsePluginManifest,
} from "../../../shared/plugins/manifest.js";
import type {
  InstalledPlugin,
  PluginBackgroundRefreshState,
  PluginManifest,
  PluginPermission,
  PluginProviderAction,
  PluginProviderActionResult,
  PluginProviderGame,
  PluginProviderImportResult,
  PluginProviderCatalogue,
  PluginProviderCredentialInput,
  PluginProviderInstallTarget,
  PluginProviderJob,
  PluginProviderJobAction,
  PluginProviderProgress,
  PluginProviderManifest,
  PluginRepositoryInstallOptions,
  PluginRepositorySource,
  PluginSettingDefinition,
  PluginSettingValue,
} from "../../../shared/plugins/types.js";

import { ITCH_PLUGIN_ID } from "../../../shared/plugins/itch.js";
import {
  RECOMP_PLUGIN_ID,
  RECOMP_PROVIDER_ID,
} from "../../../shared/plugins/recomplauncher.js";
import { SAVE_SYNC_SHIPPED } from "../../../shared/save-sync-feature.js";
import type { SaveSyncExtensionInfo } from "../../../shared/plugins/save-sync-state.js";
import {
  FreeSaveSync,
  migrateLegacySaveSyncConfig,
  setSaveHookRunner,
} from "@main/services/free-save-sync";
import {
  getSaveSyncConfigStore,
  SAVE_SYNC_PLUGIN_ID,
} from "@main/services/save-sync/config";

import { PluginHostClient } from "./plugin-host-client.js";
import { PluginRepositoryService } from "./plugin-repository.js";
import {
  readPluginSignatureKeyId,
  readTrustedPluginKeys,
  validateTrustedPluginKey,
  verifyPluginPackage,
} from "./plugin-signature.js";
import {
  assertPublisherInstallAllowed,
  findOfficialPublisher,
  isTrustedOfficialPublisher,
  normalizePublisherRing,
  type OfficialPublisher,
  type PublisherKeyDefinition,
} from "./plugin-publishers.js";
import { PluginStore, computePluginDigest } from "./plugin-store.js";
import {
  isPathInside,
  normalizeProviderActionResult,
  resolveProviderLaunchExecutable,
  validateProviderExternalUrl,
} from "./provider-actions.js";
import {
  ProviderJobService,
  type ProviderJobServiceOptions,
} from "./provider-jobs.js";
import {
  isSafeManifestPath,
  providerJobFolderName,
} from "../../../shared/plugins/provider-jobs.js";

const MAX_ARCHIVE_FILES = 2_000;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

/**
 * The service may be emitted as a chunk under out/main/chunks while the host
 * entry stays in out/main. Resolve the first existing candidate so a packaged
 * asar and a plain build use the same path.
 */
const resolveDefaultPluginHostPath = (): string => {
  const candidates = [
    path.join(__dirname, "plugin-host.js"),
    path.join(__dirname, "..", "plugin-host.js"),
  ];
  if (typeof app.getAppPath === "function") {
    candidates.push(
      path.join(app.getAppPath(), "out", "main", "plugin-host.js")
    );
  }
  return (
    candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]!
  );
};

const MAX_HTTP_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_HTTP_REQUEST_BYTES = 1024 * 1024;
const MAX_PROVIDER_DOWNLOAD_BYTES = 4 * 1024 * 1024 * 1024;
const PROVIDER_DOWNLOAD_PROGRESS_MS = 500;
const PROVIDER_DOWNLOAD_STATUS_MS = 1_000;
const MAX_STORAGE_VALUE_BYTES = 64 * 1024;
const CREDENTIAL_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;
const PLUGIN_SETTINGS_STORAGE_KEY = "plugin-settings";
const PLUGIN_REFRESH_STORAGE_KEY = "provider-refresh-state";
const BUNDLED_SEEDS_FILE = "bundled-plugins.json";
const PUBLISHER_SEEDS_FILE = "seeded-publisher-keys.json";
const REFRESH_SWEEP_INTERVAL_MS = 60_000;
const REFRESH_START_DELAY_MS = 20_000;

const isManagedProviderPackage = (pluginId: string) =>
  pluginId === ITCH_PLUGIN_ID || pluginId === RECOMP_PLUGIN_ID;

interface PluginServiceOptions {
  baseDirectory?: string;
  hostPath?: string;
  repositoryService?: PluginRepositoryService;
  currentVersion?: string;
  store?: PluginStore;
  /** Repository shipped with the product; seeded into a profile once. */
  defaultRepositoryUrl?: string;
  /** Publisher keys shipped with the product; seeded into a profile once. */
  defaultPublishers?: readonly PublisherKeyDefinition[];
  /** Single-key compatibility for older callers and tests. */
  defaultPublisher?: { keyId: string; publicKeyPem: string };
  jobService?: ProviderJobService;
}

interface CapabilityRequest {
  url?: unknown;
  init?: unknown;
  key?: unknown;
  value?: unknown;
  apiKey?: unknown;
  libraryPath?: unknown;
  game?: unknown;
  backupId?: unknown;
  label?: unknown;
  allowWhileRunning?: unknown;
  safety?: unknown;
  enabled?: unknown;
  settings?: unknown;
  folderPath?: unknown;
  jobId?: unknown;
  objectId?: unknown;
  title?: unknown;
  destination?: unknown;
}

const SAVE_SYNC_SHOPS = [
  "steam",
  "epic",
  "itch",
  "custom",
  "launchbox",
] as const;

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

interface ProviderOperationOptions {
  credential?: PluginProviderCredentialInput;
  signal?: AbortSignal;
  requireDeclaredCredential?: boolean;
  onProgress?: (progress: PluginProviderProgress) => void;
}

const providerLibraryPrefix = (
  manifest: PluginManifest,
  provider: PluginProviderManifest
) =>
  manifest.sdkVersion >= 3 && provider.shop === "custom"
    ? `${manifest.id}_${provider.id}_`
    : "";

const validateProviderGames = (
  value: unknown,
  shop: ProviderGame["shop"],
  prefix: string,
  legacyObjectIdPrefix?: string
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

    if (
      prefix &&
      (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(game.objectId.trim()) ||
        prefix.length + game.objectId.trim().length > 200)
    ) {
      throw new Error("plugin/invalid-provider-object-id");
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
      objectId: `${prefix}${game.objectId.trim()}`,
      title: game.title.trim(),
      iconUrl: optionalUrl(game.iconUrl, "icon"),
      coverImageUrl: optionalUrl(game.coverImageUrl, "cover"),
      description:
        typeof game.description === "string" && game.description.trim()
          ? game.description.trim().slice(0, 2_000)
          : null,
      developers: Array.isArray(game.developers)
        ? game.developers
            .filter((value): value is string => typeof value === "string")
            .map((value) => value.trim().slice(0, 200))
            .filter((value) => value.length > 0)
            .slice(0, 20)
        : [],
      tags: Array.isArray(game.tags)
        ? game.tags
            .filter((value): value is string => typeof value === "string")
            .map((value) => value.trim().slice(0, 48))
            .filter((value) => value.length > 0)
            .slice(0, 20)
        : [],
      publishers: Array.isArray(game.publishers)
        ? game.publishers
            .filter((value): value is string => typeof value === "string")
            .map((value) => value.trim().slice(0, 200))
            .filter((value) => value.length > 0)
            .slice(0, 20)
        : [],
      releaseDate:
        typeof game.releaseDate === "string" &&
        game.releaseDate.trim().length > 0 &&
        game.releaseDate.trim().length <= 40 &&
        !Number.isNaN(Date.parse(game.releaseDate.trim()))
          ? game.releaseDate.trim()
          : null,
      // One bad screenshot URL must not fail the whole import; drop it and
      // keep the rest of the gallery.
      screenshots: Array.isArray(game.screenshots)
        ? game.screenshots
            .filter((value): value is string => typeof value === "string")
            .map((value) => {
              try {
                const parsed = new URL(value);
                return parsed.protocol === "https:" ||
                  parsed.protocol === "http:"
                  ? parsed.toString()
                  : null;
              } catch {
                return null;
              }
            })
            .filter((value): value is string => Boolean(value))
            .slice(0, 40)
        : [],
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
      installed:
        game.installed === true
          ? true
          : game.installed === false
            ? false
            : undefined,
      updateAvailable: game.updateAvailable === true,
      legacyObjectId:
        legacyObjectIdPrefix &&
        typeof game.legacyObjectId === "string" &&
        /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(game.legacyObjectId.trim()) &&
        game.legacyObjectId.trim().startsWith(legacyObjectIdPrefix) &&
        game.legacyObjectId.trim() !== `${prefix}${game.objectId.trim()}`
          ? game.legacyObjectId.trim()
          : null,
    };
  });
};

export class PluginService {
  private readonly store: PluginStore;
  private readonly hostPath: string;
  private readonly baseDirectory: string;
  private readonly repositories: PluginRepositoryService;
  private readonly publisherRing: readonly OfficialPublisher[];
  private readonly providerJobs: ProviderJobService;
  private hosts = new Map<string, PluginHostClient>();
  private hostFailureCounts = new Map<string, number>();
  private activeSaveProviderPluginId: string | null = null;
  private activeImports = new Set<string>();
  private importCredentials = new Map<string, { key: string; value: string }>();
  private initialization?: Promise<void>;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshSweepRunning = false;

  constructor(options: PluginServiceOptions = {}) {
    this.baseDirectory =
      options.baseDirectory ??
      path.join(SystemPath.getPath("userData"), "plugins");
    this.store = options.store ?? new PluginStore(this.baseDirectory);
    this.hostPath = options.hostPath ?? resolveDefaultPluginHostPath();
    this.publisherRing = normalizePublisherRing(
      options.defaultPublishers ??
        (options.defaultPublisher
          ? [{ ...options.defaultPublisher, status: "active" }]
          : [])
    );
    const jobOptions: ProviderJobServiceOptions = {
      storagePath: path.join(this.baseDirectory, "provider-jobs.json"),
      onUpdated: (job) =>
        WindowManager.sendToAppWindows("on-plugin-provider-job-updated", job),
    };
    this.providerJobs =
      options.jobService ?? new ProviderJobService(jobOptions);
    this.repositories =
      options.repositoryService ??
      new PluginRepositoryService({
        baseDirectory: this.baseDirectory,
        currentVersion: options.currentVersion ?? app.getVersion(),
        listInstalled: () => this.list(),
        installPackage: (packagePath, installOptions) =>
          this.installFromPath(packagePath, installOptions),
        defaultRepositoryUrl: options.defaultRepositoryUrl,
      });
  }

  initialize(): Promise<void> {
    this.initialization ??= (async () => {
      await this.providerJobs.initialize();
      await this.store.cleanupStaging();
      await this.seedDefaultPublishers();
      await this.reconcilePublisherBindings();
      if (SAVE_SYNC_SHIPPED) {
        setSaveHookRunner((hook, context) =>
          this.invokeSaveHook(hook, context)
        );
        await this.refreshSaveSyncActivation();
      } else {
        setSaveHookRunner(null);
        this.activeSaveProviderPluginId = null;
      }
    })().catch((error) => {
      this.initialization = undefined;
      throw error;
    });
    return this.initialization;
  }

  private get publisherSeedsPath() {
    return path.join(this.baseDirectory, PUBLISHER_SEEDS_FILE);
  }

  private async readSeededPublisherKeys(): Promise<string[]> {
    try {
      const value = JSON.parse(
        await fsp.readFile(this.publisherSeedsPath, "utf8")
      );
      if (
        typeof value === "object" &&
        value !== null &&
        Array.isArray((value as { keyIds?: unknown }).keyIds)
      ) {
        return (value as { keyIds: unknown[] }).keyIds.filter(
          (keyId): keyId is string => typeof keyId === "string"
        );
      }
    } catch {
      // Missing marker: seed once below.
    }
    return [];
  }

  private async writeSeededPublisherKeys(keyIds: string[]): Promise<void> {
    await fsp.mkdir(this.baseDirectory, { recursive: true });
    const target = this.publisherSeedsPath;
    const temporary = `${target}.${Date.now()}.tmp`;
    await fsp.writeFile(
      temporary,
      `${JSON.stringify({ version: 1, keyIds: [...new Set(keyIds)] }, null, 2)}\n`
    );
    await fsp.rename(temporary, target);
  }

  /**
   * Trusts every product publisher key once. A per-key marker keeps a
   * deliberate removal effective: revoking a key must not be undone by a
   * restart, while a newly added ring key is still seeded exactly once.
   */
  private async seedDefaultPublishers() {
    if (this.publisherRing.length === 0) return;
    const seeded = await this.readSeededPublisherKeys();
    const pending = this.publisherRing.filter(
      (publisher) => !seeded.includes(publisher.keyId)
    );
    if (pending.length === 0) return;

    try {
      const keys = await readTrustedPluginKeys(this.trustedKeysPath);
      let changed = false;
      for (const publisher of pending) {
        if (!keys[publisher.keyId]) {
          keys[publisher.keyId] = publisher.publicKeyPem;
          changed = true;
          logger.info(`[plugins] trusted ${publisher.keyId} (GNF Extensions)`);
        }
      }
      if (changed) await this.writeTrustedPluginKeys(keys);
      await this.writeSeededPublisherKeys([
        ...seeded,
        ...pending.map((publisher) => publisher.keyId),
      ]);
    } catch (error) {
      logger.warn("[plugins] could not seed official publishers", error);
    }
  }

  private async publisherKeyIdFor(
    plugin: InstalledPlugin
  ): Promise<string | null> {
    return (
      plugin.publisherKeyId ??
      (await readPluginSignatureKeyId(plugin.directory))
    );
  }

  private assertManagedPublisher(
    pluginId: string,
    keyId: string | null,
    trustedKeys: Record<string, string>
  ) {
    if (!isManagedProviderPackage(pluginId) || this.publisherRing.length === 0)
      return;
    if (!isTrustedOfficialPublisher(this.publisherRing, trustedKeys, keyId)) {
      throw new Error("plugin/managed-publisher-required");
    }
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
      // A package shipped with Hydra is trusted by the app distribution and has
      // no external publisher key to reconcile.
      if (plugin.trust === "bundled") continue;
      const keyId =
        plugin.trust === "verified"
          ? await this.publisherKeyIdFor(plugin)
          : null;
      try {
        this.assertManagedPublisher(plugin.manifest.id, keyId, trustedKeys);
      } catch (error) {
        if (plugin.enabled) {
          await this.store.setEnabled(plugin.manifest.id, false);
          this.stopHost(plugin.manifest.id);
          await this.providerJobs.markPluginJobsInterrupted(plugin.manifest.id);
          logger.warn(
            `[plugins] disabled ${plugin.manifest.id}: official publisher required`,
            error
          );
        }
        continue;
      }
      if (plugin.trust !== "verified") continue;
      if (!keyId) {
        if (plugin.enabled) {
          await this.store.setEnabled(plugin.manifest.id, false);
          this.stopHost(plugin.manifest.id);
          await this.providerJobs.markPluginJobsInterrupted(plugin.manifest.id);
          logger.warn(
            `[plugins] disabled ${plugin.manifest.id}: publisher binding is missing`
          );
        }
        continue;
      }
      if (!plugin.publisherKeyId) {
        await this.store.setPublisherKeyId(plugin.manifest.id, keyId);
      }
      const official = findOfficialPublisher(this.publisherRing, keyId);
      if (
        plugin.enabled &&
        (!trustedKeys[keyId] ||
          (official && trustedKeys[keyId] !== official.publicKeyPem))
      ) {
        await this.store.setEnabled(plugin.manifest.id, false);
        this.stopHost(plugin.manifest.id);
        await this.providerJobs.markPluginJobsInterrupted(plugin.manifest.id);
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
          backgroundRefresh: await this.readBackgroundRefreshState(plugin),
        };
      })
    );
  }

  /**
   * Seeds packages shipped with Hydra once. A package the user removed stays
   * removed, and a rollback pins its version so the next startup does not undo
   * it. Bundled packages are trusted by the app distribution, not by a remote
   * repository signature.
   */
  async seedBundledPlugins(sourceRoot: string): Promise<void> {
    await this.initialize();
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(sourceRoot, { withFileTypes: true });
    } catch {
      return;
    }

    const seeds = await this.readBundledSeeds();
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const directory = path.join(sourceRoot, entry.name);
      try {
        const manifest = parsePluginManifest(
          JSON.parse(
            await fsp.readFile(path.join(directory, "manifest.json"), "utf8")
          )
        );
        const seed = seeds[manifest.id];
        if (seed?.removed || seed?.pinned) continue;

        const existing = await this.store.get(manifest.id);
        if (existing) {
          if (existing.trust !== "bundled") continue;
          if (
            comparePluginVersions(
              manifest.version,
              existing.manifest.version
            ) <= 0
          ) {
            continue;
          }
        }

        const installed = await this.store.installFromDirectory(directory, {
          trust: "bundled",
          publisherKeyId: null,
        });
        seeds[manifest.id] = {
          version: installed.manifest.version,
          removed: false,
          pinned: false,
        };
        await this.writeBundledSeeds(seeds);
        this.stopHost(manifest.id);
        await this.providerJobs.markPluginJobsInterrupted(manifest.id);
        logger.info(
          `[plugins] installed bundled ${"package"} ${manifest.id} ${manifest.version}`
        );
      } catch (error) {
        logger.warn(
          `[plugins] could not seed bundled plugin from ${directory}`,
          error
        );
      }
    }
  }

  private get bundledSeedsPath() {
    return path.join(this.baseDirectory, BUNDLED_SEEDS_FILE);
  }

  private async readBundledSeeds(): Promise<
    Record<string, { version: string; removed: boolean; pinned: boolean }>
  > {
    try {
      const parsed = JSON.parse(
        await fsp.readFile(this.bundledSeedsPath, "utf8")
      ) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      const seeds = (parsed as { seeds?: unknown }).seeds;
      if (!seeds || typeof seeds !== "object" || Array.isArray(seeds)) {
        return {};
      }
      return Object.fromEntries(
        Object.entries(seeds as Record<string, unknown>).flatMap(
          ([id, value]) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) {
              return [];
            }
            const record = value as {
              version?: unknown;
              removed?: unknown;
              pinned?: unknown;
            };
            return typeof record.version === "string"
              ? [
                  [
                    id,
                    {
                      version: record.version,
                      removed: record.removed === true,
                      pinned: record.pinned === true,
                    },
                  ] as const,
                ]
              : [];
          }
        )
      );
    } catch {
      return {};
    }
  }

  private async writeBundledSeeds(
    seeds: Record<
      string,
      { version: string; removed: boolean; pinned: boolean }
    >
  ): Promise<void> {
    await fsp.mkdir(this.baseDirectory, { recursive: true });
    const temporary = `${this.bundledSeedsPath}.tmp`;
    await fsp.writeFile(
      temporary,
      `${JSON.stringify({ version: 1, seeds }, null, 2)}\n`
    );
    await fsp.rename(temporary, this.bundledSeedsPath);
  }

  private async markBundledRemoved(pluginId: string) {
    const seeds = await this.readBundledSeeds();
    const existing = seeds[pluginId];
    if (!existing && !isManagedProviderPackage(pluginId)) return;
    seeds[pluginId] = {
      version: existing?.version ?? "0.0.0",
      pinned: existing?.pinned ?? false,
      removed: true,
    };
    await this.writeBundledSeeds(seeds);
  }

  private async pinBundledVersion(pluginId: string, version: string) {
    const seeds = await this.readBundledSeeds();
    if (!seeds[pluginId]) return;
    seeds[pluginId] = { version, removed: false, pinned: true };
    await this.writeBundledSeeds(seeds);
  }

  async getManagedIntegration(pluginId: string, providerId: string) {
    await this.initialize();
    const plugin = await this.store.get(pluginId);
    if (plugin) {
      const declared = plugin.manifest.providers?.some(
        (provider) => provider.id === providerId
      );
      return plugin.enabled && declared ? "plugin" : "unavailable";
    }
    return (await this.readBundledSeeds())[pluginId]?.removed
      ? "unavailable"
      : "native";
  }

  async getCredential(pluginId: string, key: string): Promise<string | null> {
    const plugin = await this.store.get(pluginId);
    if (!plugin) throw new Error("plugin/not-installed");
    this.assertCredentialAccess(plugin.manifest);
    return this.readCredential(plugin.manifest, key);
  }

  async setCredential(
    pluginId: string,
    key: string,
    value: string
  ): Promise<void> {
    const plugin = await this.store.get(pluginId);
    if (!plugin) throw new Error("plugin/not-installed");
    await this.writeCredential(plugin.manifest, key, value);
  }

  async deleteCredential(pluginId: string, key: string): Promise<void> {
    const plugin = await this.store.get(pluginId);
    if (!plugin) throw new Error("plugin/not-installed");
    await this.removeCredential(plugin.manifest, key);
  }

  private async readRefreshState(
    pluginId: string
  ): Promise<
    Record<string, { lastRefreshAt: string | null; lastError: string | null }>
  > {
    const data = await this.readStorageFile(pluginId);
    const raw = data[PLUGIN_REFRESH_STORAGE_KEY];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).flatMap(
        ([providerId, value]) => {
          if (!value || typeof value !== "object" || Array.isArray(value)) {
            return [];
          }
          const record = value as {
            lastRefreshAt?: unknown;
            lastError?: unknown;
          };
          return [
            [
              providerId,
              {
                lastRefreshAt:
                  typeof record.lastRefreshAt === "string"
                    ? record.lastRefreshAt
                    : null,
                lastError:
                  typeof record.lastError === "string"
                    ? record.lastError
                    : null,
              },
            ],
          ];
        }
      )
    );
  }

  private async writeRefreshState(
    pluginId: string,
    providerId: string,
    state: { lastRefreshAt: string; lastError: string | null }
  ): Promise<void> {
    const data = await this.readStorageFile(pluginId);
    const current =
      data[PLUGIN_REFRESH_STORAGE_KEY] &&
      typeof data[PLUGIN_REFRESH_STORAGE_KEY] === "object" &&
      !Array.isArray(data[PLUGIN_REFRESH_STORAGE_KEY])
        ? (data[PLUGIN_REFRESH_STORAGE_KEY] as Record<string, unknown>)
        : {};
    data[PLUGIN_REFRESH_STORAGE_KEY] = {
      ...current,
      [providerId]: state,
    };
    await this.writeStorageFile(pluginId, data);
  }

  private async readBackgroundRefreshState(
    plugin: InstalledPlugin
  ): Promise<PluginBackgroundRefreshState[]> {
    const providers = (plugin.manifest.providers ?? []).filter(
      (provider) => provider.refreshIntervalMinutes !== undefined
    );
    if (providers.length === 0) return [];

    const state = await this.readRefreshState(plugin.manifest.id);
    const now = Date.now();
    return providers.map((provider) => {
      const intervalMinutes = provider.refreshIntervalMinutes!;
      const lastRefreshAt = state[provider.id]?.lastRefreshAt ?? null;
      const lastTimestamp = lastRefreshAt ? Date.parse(lastRefreshAt) : NaN;
      const nextTimestamp = Number.isFinite(lastTimestamp)
        ? lastTimestamp + intervalMinutes * 60_000
        : now + intervalMinutes * 60_000;
      return {
        providerId: provider.id,
        intervalMinutes,
        lastRefreshAt,
        nextRefreshAt: new Date(nextTimestamp).toISOString(),
        lastError: state[provider.id]?.lastError ?? null,
      };
    });
  }

  startBackgroundRefresh(): void {
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      void this.refreshSweep();
      this.refreshTimer = setInterval(
        () => void this.refreshSweep(),
        REFRESH_SWEEP_INTERVAL_MS
      );
    }, REFRESH_START_DELAY_MS);
    // Background work must not keep Hydra alive on its own.
    this.refreshTimer.unref?.();
  }

  stopBackgroundRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }

  private async refreshSweep(): Promise<void> {
    if (this.refreshSweepRunning) return;
    this.refreshSweepRunning = true;
    try {
      const plugins = await this.list();
      for (const plugin of plugins) {
        if (!plugin.enabled) continue;
        for (const provider of plugin.manifest.providers ?? []) {
          if (provider.refreshIntervalMinutes === undefined) continue;
          if (!this.hasPermission(plugin.manifest, "background:refresh")) {
            continue;
          }
          const states = await this.readBackgroundRefreshState(plugin);
          const state = states.find(
            (entry) => entry.providerId === provider.id
          );
          if (!state?.nextRefreshAt) continue;
          if (Date.parse(state.nextRefreshAt) > Date.now()) continue;

          try {
            await this.importProvider(plugin.manifest.id, provider.id);
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            if (message === "plugin/import-in-progress") continue;
            if (!(await this.store.get(plugin.manifest.id))?.enabled) continue;
            await this.writeRefreshState(plugin.manifest.id, provider.id, {
              lastRefreshAt: state.lastRefreshAt ?? new Date().toISOString(),
              lastError: message.slice(0, 500),
            }).catch(() => {});
            logger.warn(
              `[plugins] background refresh failed for ${plugin.manifest.id}/${provider.id}`,
              error
            );
          }
        }
      }
    } finally {
      this.refreshSweepRunning = false;
    }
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
    await this.providerJobs.markPluginJobsInterrupted(pluginId);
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
    await this.initialize();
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
    const official = findOfficialPublisher(this.publisherRing, keyId);
    if (official && normalized !== official.publicKeyPem) {
      throw new Error("plugin/managed-publisher-required");
    }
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
      if (plugin.trust !== "verified") continue;
      const installedKeyId = await this.publisherKeyIdFor(plugin);
      if (installedKeyId !== keyId) continue;
      if (!plugin.publisherKeyId) {
        await this.store.setPublisherKeyId(plugin.manifest.id, keyId);
      }
      if (!plugin.enabled) continue;
      await this.store.setEnabled(plugin.manifest.id, false);
      this.stopHost(plugin.manifest.id);
      await this.providerJobs.markPluginJobsInterrupted(plugin.manifest.id);
      logger.warn(
        `[plugins] disabled ${plugin.manifest.id}: publisher key ${keyId} was removed`
      );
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
      if (
        options.expectedManifest?.publisherKeyId &&
        options.expectedManifest.publisherKeyId !== publisherKeyId
      ) {
        throw new Error("plugin/repository-publisher-mismatch");
      }
      this.assertManagedPublisher(manifest.id, publisherKeyId, trustedKeys);

      // A verified publisher owns its plugin id. Official keys may hand a
      // package forward to the active key once, but no key can take over from
      // a non-official publisher and no package may move backwards.
      const existing = await this.store.get(manifest.id);
      assertPublisherInstallAllowed({
        ring: this.publisherRing,
        publisherKeyId,
        version: manifest.version,
        existing: existing
          ? {
              publisherKeyId: await this.publisherKeyIdFor(existing),
              version: existing.manifest.version,
            }
          : null,
      });

      const installed = await this.store.installFromDirectory(sourceDirectory, {
        trust,
        publisherKeyId,
      });
      // The package files were replaced. Never let the next import reuse a
      // host that still has the old code and manifest permissions in memory.
      this.stopHost(installed.manifest.id);
      await this.providerJobs.markPluginJobsInterrupted(installed.manifest.id);
      await this.refreshSaveSyncActivation();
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
    await this.markBundledRemoved(pluginId);
    const installed = await this.store.get(pluginId);
    if (installed?.manifest.saveProvider) {
      const settings = await this.readPluginSettings(installed.manifest);
      await getSaveSyncConfigStore(
        SystemPath.getPath("userData")
      ).setProviderSettings(settings);
    }
    await this.store.setEnabled(pluginId, false);
    this.stopHost(pluginId);
    await this.providerJobs.markPluginJobsInterrupted(pluginId);
    await this.store.uninstall(pluginId);
    await this.refreshSaveSyncActivation();
    // Managed packages may be reinstalled by the same verified publisher.
    if (isManagedProviderPackage(pluginId)) return;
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

  getProviderJobService(): ProviderJobService {
    return this.providerJobs;
  }

  /** Finds the enabled provider that owns a custom-catalogue game. */
  async findProviderForGame(
    shop: PluginProviderManifest["shop"],
    objectId: string
  ): Promise<PluginProviderInstallTarget | null> {
    await this.initialize();
    const installed = await this.store.list();
    for (const plugin of installed) {
      if (!plugin.enabled) continue;
      for (const provider of plugin.manifest.providers ?? []) {
        if (provider.shop !== shop) continue;
        const prefix = providerLibraryPrefix(plugin.manifest, provider);
        if (!objectId.startsWith(prefix)) continue;
        if (!provider.actions?.length) continue;
        return {
          pluginId: plugin.manifest.id,
          providerId: provider.id,
          name: provider.name,
          actions: [...provider.actions],
          jobs: [...(provider.jobs ?? [])],
          supportsPause: provider.supportsPause === true,
        };
      }
    }
    return null;
  }

  async retryProviderJob(jobId: string): Promise<PluginProviderActionResult> {
    const job = await this.providerJobs.get(jobId);
    if (!job || job.status !== "interrupted") {
      throw new Error("plugin/provider-job-not-interrupted");
    }
    if (!job.canPause && job.action === "uninstall") {
      throw new Error("plugin/provider-job-not-retryable");
    }
    const target = await this.findProviderForGame(job.shop, job.objectId);
    if (
      !target ||
      target.pluginId !== job.pluginId ||
      target.providerId !== job.providerId ||
      !target.jobs.includes(job.action)
    ) {
      throw new Error("plugin/provider-job-target-unavailable");
    }
    const result = await this.runProviderAction(
      job.pluginId,
      job.providerId,
      job.action,
      job.objectId,
      { destination: job.destination }
    );
    if (result.kind === "installed" || result.kind === "uninstalled") {
      await this.providerJobs.dismiss(job.id);
    }
    return result;
  }

  async cancelProviderJob(jobId: string): Promise<PluginProviderJob> {
    const job = await this.providerJobs.cancel(jobId);
    if (job.status === "cancelling") {
      const timer = setTimeout(() => {
        void this.forceCancelProviderJob(jobId);
      }, 30_000);
      timer.unref?.();
    }
    return job;
  }

  private async forceCancelProviderJob(jobId: string): Promise<void> {
    const job = await this.providerJobs.get(jobId);
    if (!job || job.status !== "cancelling") return;
    this.stopHost(job.pluginId);
    await this.providerJobs.finishCancellation(jobId);
  }

  async setEnabled(pluginId: string, enabled: boolean) {
    await this.initialize();
    if (enabled) {
      const plugin = await this.store.get(pluginId);
      if (!plugin) throw new Error("plugin/not-installed");
      if (plugin.trust !== "bundled") {
        const keyId =
          plugin.trust === "verified"
            ? await this.publisherKeyIdFor(plugin)
            : null;
        const trustedKeys = await readTrustedPluginKeys(this.trustedKeysPath);
        this.assertManagedPublisher(pluginId, keyId, trustedKeys);
        if (plugin.trust === "verified" && !keyId)
          throw new Error("plugin/publisher-key-missing");
        if (keyId && !trustedKeys[keyId]) {
          throw new Error("plugin/publisher-key-revoked");
        }
      }
    }
    await this.store.setEnabled(pluginId, enabled);
    if (!enabled) {
      this.stopHost(pluginId);
      await this.providerJobs.markPluginJobsInterrupted(pluginId);
    }
    await this.refreshSaveSyncActivation();
  }

  async rollback(pluginId: string): Promise<InstalledPlugin> {
    this.stopHost(pluginId);
    await this.providerJobs.markPluginJobsInterrupted(pluginId);
    const plugin = await this.store.rollback(pluginId);
    // The rollback package may have been signed by an older publisher key.
    // Rebind the registry to the bytes actually restored instead of leaving
    // the newer key id attached to older code.
    if (plugin.trust === "verified") {
      const restoredKeyId = await readPluginSignatureKeyId(plugin.directory);
      if (restoredKeyId) {
        await this.store.setPublisherKeyId(pluginId, restoredKeyId);
        const trustedKeys = await readTrustedPluginKeys(this.trustedKeysPath);
        if (!trustedKeys[restoredKeyId]) {
          await this.store.setEnabled(pluginId, false);
          logger.warn(
            `[plugins] disabled ${pluginId}: rollback publisher key ${restoredKeyId} is revoked`
          );
        }
      }
    }
    // A deliberate rollback must not be undone by the bundled seed on the
    // next launch. Pin the version the user chose.
    await this.pinBundledVersion(
      plugin.manifest.id,
      plugin.manifest.version
    ).catch(() => {});
    await this.refreshSaveSyncActivation();
    return (await this.store.get(pluginId)) ?? plugin;
  }

  async importProvider(
    pluginId: string,
    providerId: string,
    options: ProviderOperationOptions = {}
  ): Promise<PluginProviderImportResult> {
    return this.withProviderOperation(pluginId, async () => {
      const { plugin, provider, games, skipped, signal } =
        await this.enumerateProvider(pluginId, providerId, options, false);

      const existing = (await gamesSublevel.iterator().all()) as Array<
        [string, Game]
      >;
      signal.throwIfAborted();
      const result = await importProviderGames({
        providerId: provider.id,
        games,
        signal,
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

      signal.throwIfAborted();
      await this.rememberProviderCredential(plugin.manifest, options);
      if (provider.refreshIntervalMinutes !== undefined) {
        await this.writeRefreshState(pluginId, provider.id, {
          lastRefreshAt: new Date().toISOString(),
          lastError: null,
        }).catch(() => {});
      }

      return {
        pluginId,
        ...result,
        skipped: result.skipped + skipped,
        installed: games.filter((game) => Boolean(game.installFolder)).length,
      };
    });
  }

  private readonly operationProgress = new Map<
    string,
    NonNullable<ProviderOperationOptions["onProgress"]>
  >();

  async browseProvider(
    pluginId: string,
    providerId: string,
    options: ProviderOperationOptions = {}
  ): Promise<PluginProviderCatalogue> {
    return this.withProviderOperation(pluginId, async () => {
      const { plugin, games, signal, skipped } = await this.enumerateProvider(
        pluginId,
        providerId,
        options,
        true
      );
      signal.throwIfAborted();
      await this.rememberProviderCredential(plugin.manifest, options);
      return {
        skipped,
        games: games.map(
          ({
            objectId,
            title,
            coverImageUrl,
            iconUrl,
            description,
            developers,
            publishers,
            tags,
            releaseDate,
            screenshots,
            installed,
          }) => ({
            objectId,
            title,
            coverImageUrl,
            ...(iconUrl ? { iconUrl } : {}),
            ...(description ? { description } : {}),
            ...(developers?.length ? { developers } : {}),
            ...(publishers?.length ? { publishers } : {}),
            ...(tags?.length ? { tags } : {}),
            ...(releaseDate ? { releaseDate } : {}),
            ...(screenshots?.length ? { screenshots } : {}),
            ...(installed === undefined ? {} : { installed }),
          })
        ),
      };
    });
  }

  /**
   * Whether the provider already holds a saved credential. Setup screens use
   * this to show "connected" instead of asking for the key again; the value
   * itself never leaves the main process.
   */
  async hasProviderCredential(
    pluginId: string,
    providerId: string
  ): Promise<boolean> {
    const plugin = await this.store.get(pluginId);
    if (!plugin) return false;
    const provider = plugin.manifest.providers?.find(
      (entry) => entry.id === providerId
    );
    if (!provider) return false;
    const credential = getPluginProviderCredential(plugin.manifest, provider);
    if (!credential) return false;
    try {
      return Boolean(
        await this.readCredential(plugin.manifest, credential.key)
      );
    } catch {
      return false;
    }
  }

  async forgetProviderCredential(
    pluginId: string,
    providerId: string
  ): Promise<void> {
    await this.withProviderOperation(pluginId, async () => {
      await this.initialize();
      const plugin = await this.store.get(pluginId);
      if (!plugin?.enabled) throw new Error("plugin/provider-unavailable");
      const provider = plugin.manifest.providers?.find(
        (entry) => entry.id === providerId
      );
      const credential = provider
        ? getPluginProviderCredential(plugin.manifest, provider)
        : undefined;
      if (!credential)
        throw new Error("plugin/provider-credential-not-declared");
      await this.removeCredential(plugin.manifest, credential.key);
    });
  }

  private async rememberProviderCredential(
    manifest: PluginManifest,
    { credential }: ProviderOperationOptions
  ) {
    if (credential?.persist) {
      await this.writeCredential(manifest, credential.key, credential.value);
    }
  }

  private async withProviderOperation<T>(
    pluginId: string,
    run: () => Promise<T>
  ) {
    if (this.activeImports.has(pluginId)) {
      throw new Error("plugin/import-in-progress");
    }
    this.activeImports.add(pluginId);
    try {
      return await run();
    } finally {
      this.importCredentials.delete(pluginId);
      this.activeImports.delete(pluginId);
    }
  }

  private async enumerateProvider(
    pluginId: string,
    providerId: string,
    options: ProviderOperationOptions,
    browse: boolean
  ) {
    if (options.signal?.aborted) throw new Error("plugin/cancelled");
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
        await this.providerJobs.markPluginJobsInterrupted(pluginId);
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
    if (browse && !provider.catalogue) {
      throw new Error("plugin/provider-catalogue-not-declared");
    }
    const declaredCredential = getPluginProviderCredential(
      plugin.manifest,
      provider
    );
    if (
      options.credential &&
      (options.requireDeclaredCredential ||
        declaredCredential ||
        plugin.manifest.sdkVersion >= 3) &&
      options.credential.key !== declaredCredential?.key
    ) {
      throw new Error("plugin/provider-credential-not-declared");
    }
    if (
      !plugin.manifest.permissions.includes(
        `library:import:${provider.shop}` as PluginPermission
      )
    ) {
      throw new Error("plugin/permission-denied");
    }

    const latest = await this.store.get(pluginId);
    if (!latest?.enabled || latest.digest !== plugin.digest) {
      throw new Error("plugin/provider-unavailable");
    }
    if (options.signal?.aborted) throw new Error("plugin/cancelled");
    if (options.credential) {
      if (!this.hasPermission(plugin.manifest, "credentials:own")) {
        throw new Error("plugin/permission-denied");
      }
      if (options.credential.persist)
        this.assertCredentialAccess(plugin.manifest);
      this.importCredentials.set(pluginId, options.credential);
    }

    const host = this.getHost(plugin);
    const assertActive = () => {
      if (options.signal?.aborted || host.signal.aborted) {
        throw new Error("plugin/cancelled");
      }
    };
    if (options.onProgress)
      this.operationProgress.set(pluginId, options.onProgress);
    let enumeration: Awaited<ReturnType<PluginHostClient["enumerate"]>>;
    try {
      enumeration = await host.enumerate(
        providerId,
        options.signal,
        browse ? "catalogue" : "library"
      );
    } catch (error) {
      await this.recordHostFailure(pluginId, error);
      throw error;
    } finally {
      this.importCredentials.delete(pluginId);
      this.operationProgress.delete(pluginId);
    }
    assertActive();
    let games = validateProviderGames(
      enumeration.games,
      provider.shop,
      providerLibraryPrefix(plugin.manifest, provider),
      provider.legacyObjectIdPrefix
    );
    if (pluginId === RECOMP_PLUGIN_ID && providerId === RECOMP_PROVIDER_ID) {
      const { fetchRecompCatalogue } = await import(
        "@main/services/recomplauncher"
      );
      const { fillRecompProviderMetadata } = await import(
        "@main/services/recomplauncher/recomplauncher-enrich"
      );
      games = fillRecompProviderMetadata(games, await fetchRecompCatalogue());
      assertActive();
    }
    const skipped =
      typeof enumeration.skipped === "number" &&
      Number.isSafeInteger(enumeration.skipped) &&
      enumeration.skipped >= 0
        ? enumeration.skipped
        : 0;
    return {
      plugin,
      provider,
      games,
      skipped,
      signal: options.signal
        ? AbortSignal.any([host.signal, options.signal])
        : host.signal,
    };
  }

  private providerHasAction(
    provider: PluginProviderManifest,
    action: PluginProviderAction
  ): boolean {
    return provider.actions?.includes(action) === true;
  }

  /**
   * Finds an active provider for a shop. The bundled provider is preferred,
   * but a user-installed provider of the same shop can be used when the
   * bundled one is disabled.
   */
  /**
   * Who owns a store, read from the plugin registry only. Launch/install runs
   * on the game-open path, so it must not pay for every plugin's settings and
   * background state just to learn whether the owner is disabled.
   */
  async getProviderShopOwnership(
    shop: PluginProviderManifest["shop"]
  ): Promise<"native" | "plugin" | "plugin-disabled"> {
    await this.initialize();
    // One ownership rule for the renderer and the main process; two
    // implementations would eventually disagree about who owns a store.
    return getShopIntegrationOwnership(await this.store.list(), shop);
  }

  async findActiveProviderForShop(
    shop: PluginProviderManifest["shop"],
    action?: PluginProviderAction,
    preferredPluginId?: string
  ): Promise<{
    plugin: InstalledPlugin;
    provider: PluginProviderManifest;
  } | null> {
    await this.initialize();
    const plugins = await this.list();
    let fallback: {
      plugin: InstalledPlugin;
      provider: PluginProviderManifest;
    } | null = null;

    for (const plugin of plugins) {
      if (!plugin.enabled) continue;
      const provider = (plugin.manifest.providers ?? []).find((entry) => {
        if (entry.shop !== shop) return false;
        return action ? this.providerHasAction(entry, action) : true;
      });
      if (!provider) continue;

      const match = { plugin, provider };
      if (preferredPluginId && plugin.manifest.id === preferredPluginId) {
        return match;
      }
      fallback ??= match;
    }
    return fallback;
  }

  /**
   * Runs one provider-owned action. Results are deliberately declarative:
   * a provider can ask Hydra to launch an owned executable, open a store URL,
   * or acknowledge an uninstall. It cannot ask for an arbitrary process spawn,
   * arbitrary shell command, or arbitrary file operation.
   */
  async runProviderAction(
    pluginId: string,
    providerId: string,
    action: PluginProviderAction,
    objectId: string,
    options: { destination?: string } = {}
  ): Promise<PluginProviderActionResult> {
    await this.initialize();
    const plugin = await this.store.get(pluginId);
    if (!plugin) throw new Error("plugin/not-installed");
    if (!plugin.enabled) throw new Error("plugin/disabled");
    if (plugin.trust === "verified") {
      const keyId = await this.publisherKeyIdFor(plugin);
      const trustedKeys = await readTrustedPluginKeys(this.trustedKeysPath);
      if (!keyId || !trustedKeys[keyId]) {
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
    if (!this.providerHasAction(provider, action)) {
      throw new Error("plugin/provider-action-not-declared");
    }
    if (
      !this.hasPermission(
        plugin.manifest,
        `provider:${action}:${provider.shop}` as PluginPermission
      )
    ) {
      throw new Error("plugin/permission-denied");
    }

    const prefix = providerLibraryPrefix(plugin.manifest, provider);
    if (!objectId.startsWith(prefix)) throw new Error("plugin/game-not-found");
    const game = await gamesSublevel.get(
      levelKeys.game(provider.shop, objectId)
    );
    if (!game || game.isDeleted) throw new Error("plugin/game-not-found");

    const latest = await this.store.get(pluginId);
    if (!latest?.enabled || latest.digest !== plugin.digest) {
      throw new Error("plugin/provider-unavailable");
    }

    const jobAction: PluginProviderJobAction | null =
      (action === "install" || action === "update" || action === "uninstall") &&
      provider.jobs?.includes(action)
        ? action
        : null;
    let job: PluginProviderJob | null = null;
    if (jobAction) {
      const destination =
        options.destination ??
        (jobAction === "update" && game.installFolderPath
          ? game.installFolderPath
          : path.join(
              SystemPath.getPath("downloads"),
              providerJobFolderName(game.title)
            ));
      job = await this.providerJobs.create({
        pluginId,
        providerId,
        shop: provider.shop,
        objectId: game.objectId,
        title: game.title,
        action: jobAction,
        destination,
        canPause: jobAction !== "uninstall" && provider.supportsPause === true,
      });
      await this.providerJobs.start(job.id);
    }

    const host = this.getHost(plugin);
    let rawResult: unknown;
    try {
      rawResult = await host.invokeProviderAction(
        providerId,
        action,
        {
          objectId: game.objectId.slice(prefix.length),
          title: game.title,
          executablePath: game.executablePath ?? null,
          installFolder: game.installFolderPath ?? null,
          installRecordId: game.itchCaveId ?? null,
          ...(job
            ? {
                job: {
                  jobId: job.id,
                  destination: job.destination,
                  action: job.action,
                  canPause: job.canPause,
                },
              }
            : {}),
        },
        job ? { timeoutMs: 0 } : {}
      );
      this.hostFailureCounts.delete(pluginId);
    } catch (error) {
      if (job) {
        const current = await this.providerJobs.get(job.id);
        if (current?.status === "cancelling") {
          await this.providerJobs.finishCancellation(job.id);
          return { kind: "cancelled" };
        }
        if (current?.status === "cancelled") {
          return { kind: "cancelled" };
        }
        if (current?.status === "interrupted") {
          // The host was stopped deliberately; keep the recoverable state.
          throw error;
        }
        if (
          current?.status === "running" ||
          current?.status === "paused" ||
          current?.status === "queued"
        ) {
          await this.providerJobs.fail(
            job.id,
            error instanceof Error ? error.message : String(error)
          );
        }
      }
      await this.recordHostFailure(pluginId, error);
      throw error;
    }

    host.signal.throwIfAborted();
    let result: PluginProviderActionResult;
    try {
      result = normalizeProviderActionResult(rawResult, provider.shop);
    } catch (error) {
      if (job) {
        await this.providerJobs.fail(
          job.id,
          error instanceof Error ? error.message : String(error)
        );
      }
      throw error;
    }

    if (result.kind === "installed") {
      if (!job || job.action === "uninstall") {
        if (job) {
          await this.providerJobs.fail(
            job.id,
            "The provider returned an unexpected installed result."
          );
        }
        throw new Error("plugin/provider-action-unexpected-result");
      }
      if (
        result.manifest.installFolder &&
        path.normalize(result.manifest.installFolder) !== job.destination &&
        !isPathInside(result.manifest.installFolder, job.destination)
      ) {
        await this.providerJobs.fail(
          job.id,
          "The provider reported an install folder outside the chosen destination."
        );
        throw new Error("plugin/provider-action-folder-outside-destination");
      }
      const installFolder = result.manifest.installFolder ?? job.destination;
      if (
        result.manifest.executablePath &&
        !isPathInside(result.manifest.executablePath, installFolder)
      ) {
        await this.providerJobs.fail(
          job.id,
          "The provider reported an executable outside the install folder."
        );
        throw new Error("plugin/provider-action-executable-outside-install");
      }

      try {
        await this.providerJobs.complete(job.id, result.manifest);
      } catch (error) {
        await this.providerJobs.fail(
          job.id,
          error instanceof Error ? error.message : String(error)
        );
        throw error;
      }
      const next = { ...game };
      next.installFolderPath = installFolder;
      next.executablePath = result.manifest.executablePath ?? undefined;
      if (result.manifest.installedSizeInBytes !== null) {
        next.installedSizeInBytes = result.manifest.installedSizeInBytes;
      }
      next.providerUpdateAvailable = false;
      if (result.manifest.version !== undefined) {
        next.providerVersion = result.manifest.version;
      }
      await gamesSublevel.put(
        levelKeys.game(provider.shop, game.objectId),
        next
      );
      return result;
    }

    if (result.kind === "cancelled") {
      if (job) await this.providerJobs.finishCancellation(job.id);
      return result;
    }

    if (result.kind === "failed") {
      if (job) await this.providerJobs.fail(job.id, result.message);
      throw new Error(result.message);
    }

    if (job && (result.kind === "launch" || result.kind === "external")) {
      await this.providerJobs.fail(
        job.id,
        "The provider returned an action result that is not valid for a job."
      );
      throw new Error("plugin/provider-action-unexpected-result");
    }

    switch (result.kind) {
      case "launch": {
        const executablePath = resolveProviderLaunchExecutable(
          {
            executablePath: game.executablePath,
            installFolder: game.installFolderPath,
            storedExecutablePath: game.executablePath,
          },
          result.executablePath ?? undefined
        );
        const { launchGame } = await import("@main/helpers");
        host.signal.throwIfAborted();
        await launchGame({
          shop: provider.shop,
          objectId: game.objectId,
          executablePath,
          launchOptions: game.launchOptions,
        });
        return result;
      }
      case "external": {
        const url = validateProviderExternalUrl(result.url, provider.shop);
        await shell.openExternal(url.toString());
        return result;
      }
      case "uninstalled": {
        if (job) {
          if (job.action !== "uninstall") {
            await this.providerJobs.fail(
              job.id,
              "The provider did not complete the installation."
            );
            throw new Error("plugin/provider-action-unexpected-result");
          }
          await this.providerJobs.complete(job.id, { files: [] });
        }
        const next = { ...game };
        delete next.executablePath;
        delete next.executablePathUpdatedAt;
        delete next.installFolderPath;
        delete next.installedSizeInBytes;
        delete next.itchCaveId;
        delete next.itchUpdateAvailable;
        delete next.providerUpdateAvailable;
        delete next.providerVersion;
        await gamesSublevel.put(
          levelKeys.game(provider.shop, game.objectId),
          next
        );
        return result;
      }
      case "message":
      case "none": {
        if (job) {
          await this.providerJobs.fail(
            job.id,
            result.kind === "message"
              ? result.message
              : "The provider did not complete the job."
          );
        }
        if (job && result.kind === "message") throw new Error(result.message);
        return result;
      }
    }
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
    await this.providerJobs.markPluginJobsInterrupted(pluginId);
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
      invoke: (method, params, signal) =>
        this.invokeCapability(plugin.manifest, method, params, signal),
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
    this.stopBackgroundRefresh();
    for (const host of this.hosts.values()) host.stop();
    this.hosts.clear();
    await this.providerJobs.flush();
  }

  /**
   * Exactly one save provider may own automatic save management. The GNF Sync
   * plugin wins when present; any other declaration stays installed but
   * inactive, so two managers can never run at once. Activation retires the
   * legacy launcher path; deactivation keeps it retired.
   */
  private async refreshSaveSyncActivation(): Promise<void> {
    if (!SAVE_SYNC_SHIPPED) {
      this.activeSaveProviderPluginId = null;
      setSaveHookRunner(null);
      return;
    }
    const installed = await this.store.list();
    // This config store belongs to GNF Sync. Another SDK 4 save provider must
    // not inherit its folder, per-game choices or legacy retirement.
    const chosen =
      installed.find(
        (plugin) =>
          plugin.enabled &&
          plugin.manifest.id === SAVE_SYNC_PLUGIN_ID &&
          Boolean(plugin.manifest.saveProvider)
      ) ?? null;
    const configStore = getSaveSyncConfigStore(SystemPath.getPath("userData"));

    if (!chosen) {
      this.activeSaveProviderPluginId = null;
      configStore.setRuntimeActive(null);
      const config = await configStore.read();
      if (config.mode === "plugin") await configStore.deactivatePlugin();
      return;
    }

    await this.restorePreservedSaveSettings(chosen);
    const migrated = await migrateLegacySaveSyncConfig().catch((error) => {
      logger.warn("[plugins] GNF Sync legacy migration failed", error);
      return false;
    });
    if (!migrated) {
      // Keep the legacy manager authoritative until the migration can read the
      // library. Activating here would retire it without its per-game choices.
      this.activeSaveProviderPluginId = null;
      configStore.setRuntimeActive(null);
      return;
    }
    await configStore.activatePlugin(
      chosen.manifest.id,
      chosen.manifest.saveProvider!.backend
    );
    configStore.setRuntimeActive(chosen.manifest.id);
    this.activeSaveProviderPluginId = chosen.manifest.id;
    await this.armProviderForMigratedGames(chosen);
  }

  /**
   * A user who already opted games into the legacy manager keeps that choice.
   * A fresh install has no enabled games, so this never turns sync on by itself.
   */
  private async armProviderForMigratedGames(
    plugin: InstalledPlugin
  ): Promise<void> {
    const definitions = plugin.manifest.settings ?? [];
    if (!definitions.some((definition) => definition.key === "enabled")) return;
    const data = await this.readStorageFile(plugin.manifest.id);
    const stored = data[PLUGIN_SETTINGS_STORAGE_KEY];
    if (
      stored &&
      typeof stored === "object" &&
      !Array.isArray(stored) &&
      (stored as Record<string, unknown>).enabled !== undefined
    ) {
      return;
    }
    const config = await getSaveSyncConfigStore(
      SystemPath.getPath("userData")
    ).read();
    const hasEnabledGame = Object.values(config.games ?? {}).some(
      (game) => (game.settings?.enabled ?? game.enabled) === true
    );
    if (!hasEnabledGame) return;
    data[PLUGIN_SETTINGS_STORAGE_KEY] = normalizePluginSettings(definitions, {
      ...(stored && typeof stored === "object" ? stored : {}),
      enabled: true,
    });
    await this.writeStorageFile(plugin.manifest.id, data);
  }

  /**
   * Restores settings saved before an uninstall. Only runs when the plugin has
   * never stored settings itself, so a reinstall cannot overwrite new choices.
   */
  private async restorePreservedSaveSettings(
    plugin: InstalledPlugin
  ): Promise<void> {
    const definitions = plugin.manifest.settings ?? [];
    if (definitions.length === 0) return;
    const preserved = await getSaveSyncConfigStore(
      SystemPath.getPath("userData")
    ).getProviderSettings();
    if (Object.keys(preserved).length === 0) return;
    const data = await this.readStorageFile(plugin.manifest.id);
    if (data[PLUGIN_SETTINGS_STORAGE_KEY] !== undefined) return;
    data[PLUGIN_SETTINGS_STORAGE_KEY] = normalizePluginSettings(
      definitions,
      preserved
    );
    await this.writeStorageFile(plugin.manifest.id, data);
  }

  /**
   * Per-game control schema from the active provider. Undefined when no
   * plugin owns saves, so the renderer keeps its built-in controls.
   */
  async getActiveSaveProviderId(): Promise<string | null> {
    await this.initialize();
    const pluginId = this.activeSaveProviderPluginId;
    if (!pluginId) return null;
    const plugin = await this.store.get(pluginId);
    return plugin?.enabled ? pluginId : null;
  }

  /**
   * The optional extension's live state for Save Sync ownership rendering.
   * Installed-but-disabled is deliberately distinct from removed so both
   * surfaces can say "built in is working, extension is optional" instead of
   * treating the extension as a broken owner.
   */
  async getSaveSyncExtensionInfo(): Promise<SaveSyncExtensionInfo> {
    await this.initialize();
    const plugin = await this.store.get(SAVE_SYNC_PLUGIN_ID);
    return {
      installed: Boolean(plugin),
      enabled: plugin?.enabled === true,
      active:
        plugin?.enabled === true &&
        this.activeSaveProviderPluginId === SAVE_SYNC_PLUGIN_ID,
    };
  }

  async getSettings(
    pluginId: string
  ): Promise<Record<string, PluginSettingValue>> {
    const plugin = await this.store.get(pluginId);
    if (!plugin) return {};
    return this.readPluginSettings(plugin.manifest);
  }

  async getActiveSaveProviderSchema(): Promise<
    PluginSettingDefinition[] | undefined
  > {
    await this.initialize();
    const pluginId = this.activeSaveProviderPluginId;
    if (!pluginId) return undefined;
    const plugin = await this.store.get(pluginId);
    if (!plugin?.enabled) return undefined;
    if (!this.hasPermission(plugin.manifest, "ui:settings-panel")) {
      return undefined;
    }
    const definitions = plugin.manifest.saveProvider?.perGameSettings ?? [];
    return definitions.length > 0 ? definitions : undefined;
  }

  async setGameSaveSettings(
    shop: GameShop,
    objectId: string,
    settings: Record<string, PluginSettingValue>
  ): Promise<Record<string, PluginSettingValue>> {
    await this.initialize();
    const pluginId = this.activeSaveProviderPluginId;
    if (!pluginId) throw new Error("save-sync/plugin-inactive");
    const plugin = await this.store.get(pluginId);
    if (!plugin?.enabled) throw new Error("save-sync/plugin-inactive");
    const definitions = plugin.manifest.saveProvider?.perGameSettings ?? [];
    if (definitions.length === 0) throw new Error("plugin/no-settings");
    const values = normalizePluginSettings(definitions, settings);
    await FreeSaveSync.setGameSettings(shop, objectId, values);
    return values;
  }

  /**
   * Runs a declared save hook in the active provider. Returning true means the
   * plugin owns this decision, even when the hook fails, so the launcher never
   * falls back to a second automatic save manager.
   */
  async invokeSaveHook(hook: string, context: unknown): Promise<boolean> {
    await this.initialize();
    const pluginId = this.activeSaveProviderPluginId;
    if (!pluginId) return false;
    const plugin = await this.store.get(pluginId);
    if (!plugin?.enabled) return false;
    if (!this.hasPermission(plugin.manifest, "saves:hooks")) return false;
    const declared = plugin.manifest.saveProvider?.hooks ?? [];
    if (!declared.includes(hook as (typeof declared)[number])) return false;
    try {
      const host = this.getHost(plugin);
      await host.invokeSaveHook(hook, context);
    } catch (error) {
      logger.warn(`[plugins] Save hook ${hook} failed`, error);
    }
    return true;
  }

  private parseSaveGame(raw: unknown): {
    shop: (typeof SAVE_SYNC_SHOPS)[number];
    objectId: string;
  } {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("plugin/saves-invalid-game");
    }
    const { shop, objectId } = raw as { shop?: unknown; objectId?: unknown };
    if (
      typeof shop !== "string" ||
      !SAVE_SYNC_SHOPS.includes(shop as (typeof SAVE_SYNC_SHOPS)[number]) ||
      typeof objectId !== "string" ||
      objectId.length === 0 ||
      objectId.length > 500
    ) {
      throw new Error("plugin/saves-invalid-game");
    }
    return {
      shop: shop as (typeof SAVE_SYNC_SHOPS)[number],
      objectId,
    };
  }

  private assertSaveCapability(manifest: PluginManifest): void {
    if (manifest.sdkVersion < 4 || !manifest.saveProvider) {
      throw new Error("plugin/capability-not-allowed");
    }
    if (!this.hasPermission(manifest, "saves:manage")) {
      throw new Error("plugin/permission-denied");
    }
    if (this.activeSaveProviderPluginId !== manifest.id) {
      throw new Error("plugin/save-provider-inactive");
    }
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
    rawParams: unknown,
    signal: AbortSignal
  ): Promise<unknown> {
    signal.throwIfAborted();
    const params = (
      rawParams && typeof rawParams === "object" ? rawParams : {}
    ) as CapabilityRequest;

    switch (method) {
      case "provider.job.progress": {
        if (manifest.sdkVersion < 3)
          throw new Error("plugin/capability-not-allowed");
        const { jobId, progress } =
          (rawParams as { jobId?: unknown; progress?: unknown }) ?? {};
        if (typeof jobId !== "string") {
          throw new Error("plugin/provider-job-not-found");
        }
        const job = await this.providerJobs.get(jobId);
        if (!job || job.pluginId !== manifest.id) {
          throw new Error("plugin/provider-job-not-found");
        }
        await this.providerJobs.reportProgress(jobId, progress);
        return { ok: true };
      }
      case "provider.job.status": {
        if (manifest.sdkVersion < 3)
          throw new Error("plugin/capability-not-allowed");
        const { jobId } = (rawParams as { jobId?: unknown }) ?? {};
        if (typeof jobId !== "string") {
          throw new Error("plugin/provider-job-not-found");
        }
        const job = await this.providerJobs.statusForPlugin(jobId, manifest.id);
        return {
          status: job.status,
          canPause: job.status === "running",
          error: job.error,
        };
      }
      case "provider.job.download":
        return this.downloadForProvider(manifest, rawParams, signal);
      case "provider.job.extract":
        return this.extractForProvider(manifest, rawParams, signal);
      case "provider.progress": {
        if (manifest.sdkVersion < 3)
          throw new Error("plugin/capability-not-allowed");
        const { phase, processed, total } =
          (rawParams as Partial<PluginProviderProgress>) ?? {};
        if (
          (phase === "enumerating" || phase === "metadata") &&
          typeof processed === "number" &&
          Number.isInteger(processed) &&
          processed >= 0 &&
          processed <= 20_000 &&
          (total === null ||
            (typeof total === "number" &&
              Number.isInteger(total) &&
              total >= processed &&
              total <= 20_000))
        ) {
          this.operationProgress.get(manifest.id)?.({
            phase,
            processed,
            total,
          });
        }
        return null;
      }
      case "http.fetch":
        return this.fetchForPlugin(manifest, params, signal);
      case "settings.get":
        return this.readPluginSettings(manifest);
      case "storage.get":
        return this.readPluginStorage(manifest.id, params.key);
      case "storage.set":
        return this.writePluginStorage(manifest.id, params.key, params.value);
      case "storage.delete":
        return this.deletePluginStorage(manifest.id, params.key);
      case "credentials.get": {
        const temporary = this.importCredentials.get(manifest.id);
        if (temporary && temporary.key === params.key) return temporary.value;
        return this.readCredential(manifest, params.key);
      }
      case "credentials.set":
        return this.writeCredential(manifest, params.key, params.value);
      case "credentials.delete":
        return this.removeCredential(manifest, params.key);
      case "library.list":
        return this.listLibraryForPlugin(manifest);
      case "integration.itch.library":
        return this.readItchLibraryForPlugin(manifest, params, signal);
      case "integration.itch.connected":
        return this.itchConnectedForPlugin(manifest);
      case "integration.itch.owned":
        return this.readItchOwnedForPlugin(manifest);
      case "integration.itch.install":
        return this.installItchForPlugin(manifest, params);
      case "integration.itch.uninstall":
        return this.uninstallItchForPlugin(manifest, params);
      case "integration.recomplauncher.library":
        return this.readRecompLauncherLibraryForPlugin(
          manifest,
          params,
          signal
        );
      case "integration.gog.connected":
        return this.gogConnectedForPlugin(manifest);
      case "integration.gog.library":
        return this.readGogLibraryForPlugin(manifest);
      case "integration.gog.install":
        return this.installGogForPlugin(manifest, params);
      case "integration.gog.uninstall":
        return this.uninstallGogForPlugin(manifest, params);
      case "saves.status": {
        this.assertSaveCapability(manifest);
        return {
          ...(await FreeSaveSync.getRuntimeState()),
          providerId: manifest.saveProvider!.id,
          backend: manifest.saveProvider!.backend,
          hooks: manifest.saveProvider!.hooks ?? [],
          perGameSettings: manifest.saveProvider!.perGameSettings ?? [],
        };
      }
      case "saves.overview": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        return FreeSaveSync.getOverview(game.shop, game.objectId);
      }
      case "saves.list": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        const overview = await FreeSaveSync.getOverview(
          game.shop,
          game.objectId
        );
        return {
          backups: overview.backups,
          newerBackup: overview.newerBackup,
          lastBackupAt: overview.lastBackupAt,
        };
      }
      case "saves.backup": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        const label = typeof params.label === "string" ? params.label : null;
        return FreeSaveSync.createBackup(game.shop, game.objectId, label, {
          allowWhileRunning: params.allowWhileRunning === true,
          safety: params.safety === true,
        });
      }
      case "saves.restore": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        if (typeof params.backupId !== "string") {
          throw new Error("plugin/saves-invalid-backup");
        }
        return FreeSaveSync.restoreBackup(
          game.shop,
          game.objectId,
          params.backupId
        );
      }
      case "saves.delete": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        if (typeof params.backupId !== "string") {
          throw new Error("plugin/saves-invalid-backup");
        }
        await FreeSaveSync.deleteBackup(
          game.shop,
          game.objectId,
          params.backupId
        );
        return { ok: true };
      }
      case "saves.setGameEnabled": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        await FreeSaveSync.setEnabled(
          game.shop,
          game.objectId,
          params.enabled === true
        );
        return FreeSaveSync.getOverview(game.shop, game.objectId);
      }
      case "saves.setGamePullBeforeLaunch": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        await FreeSaveSync.setPullBeforeLaunch(
          game.shop,
          game.objectId,
          params.value === true
        );
        return FreeSaveSync.getOverview(game.shop, game.objectId);
      }
      case "saves.gameSettings.get": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        return FreeSaveSync.getGameSettings(game.shop, game.objectId);
      }
      case "saves.gameSettings.set": {
        this.assertSaveCapability(manifest);
        const game = this.parseSaveGame(params.game);
        const definitions = manifest.saveProvider!.perGameSettings ?? [];
        if (definitions.length === 0) throw new Error("plugin/no-settings");
        const values = normalizePluginSettings(definitions, params.settings);
        await FreeSaveSync.setGameSettings(game.shop, game.objectId, values);
        return values;
      }
      case "saves.folderSuggestions":
        this.assertSaveCapability(manifest);
        return FreeSaveSync.getFolderSuggestions();
      case "saves.selectFolder": {
        this.assertSaveCapability(manifest);
        if (
          typeof params.folderPath !== "string" ||
          params.folderPath.length === 0 ||
          params.folderPath.length > 4096
        ) {
          throw new Error("plugin/saves-invalid-folder");
        }
        await FreeSaveSync.selectFolder(params.folderPath);
        return FreeSaveSync.getFolderSuggestions();
      }
      default:
        throw new Error("plugin/capability-not-allowed");
    }
  }

  private providerJobPath(job: PluginProviderJob, raw: unknown) {
    if (typeof raw !== "string" || !isSafeManifestPath(raw)) {
      throw new Error("plugin/provider-job-invalid:path");
    }
    const resolved = path.resolve(job.destination, raw);
    if (
      resolved !== path.normalize(job.destination) &&
      !isPathInside(resolved, job.destination)
    ) {
      throw new Error("plugin/provider-job-path-outside-destination");
    }
    return resolved;
  }

  private assertNetworkPermission(manifest: PluginManifest, url: URL) {
    if (
      !this.hasPermission(
        manifest,
        `network:https:${url.hostname}` as PluginPermission
      )
    ) {
      throw new Error("plugin/network-permission-denied");
    }
  }

  private async waitForProviderJobResume(
    jobId: string,
    signal: AbortSignal
  ): Promise<void> {
    for (;;) {
      signal.throwIfAborted();
      const job = await this.providerJobs.get(jobId);
      if (
        !job ||
        job.status === "cancelling" ||
        job.status === "cancelled" ||
        job.status === "interrupted" ||
        job.status === "completed" ||
        job.status === "failed"
      ) {
        throw new Error("plugin/provider-job-cancelled");
      }
      if (job.status === "running") return;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  private async providerJobForPlugin(
    manifest: PluginManifest,
    rawJobId: unknown,
    actions: readonly PluginProviderJobAction[]
  ) {
    if (manifest.sdkVersion < 3) {
      throw new Error("plugin/capability-not-allowed");
    }
    if (typeof rawJobId !== "string") {
      throw new Error("plugin/provider-job-not-found");
    }
    const job = await this.providerJobs.get(rawJobId);
    if (
      !job ||
      job.pluginId !== manifest.id ||
      !actions.includes(job.action) ||
      job.status !== "running"
    ) {
      throw new Error("plugin/provider-job-not-running");
    }
    return job;
  }

  /**
   * Downloads one provider-declared asset into its own job destination. The
   * host owns the transfer so plugins never receive a filesystem handle, and
   * every redirect hop is checked against the plugin's network allowlist.
   */
  private async downloadForProvider(
    manifest: PluginManifest,
    rawParams: unknown,
    signal: AbortSignal
  ) {
    const params = (rawParams ?? {}) as {
      jobId?: unknown;
      url?: unknown;
      path?: unknown;
      sha256?: unknown;
      sizeBytes?: unknown;
    };
    const job = await this.providerJobForPlugin(manifest, params.jobId, [
      "install",
      "update",
    ]);
    const destination = this.providerJobPath(job, params.path);
    if (
      params.sha256 !== undefined &&
      (typeof params.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/i.test(params.sha256))
    ) {
      throw new Error("plugin/provider-job-invalid:sha256");
    }
    if (
      params.sizeBytes !== undefined &&
      (typeof params.sizeBytes !== "number" ||
        !Number.isSafeInteger(params.sizeBytes) ||
        params.sizeBytes < 0 ||
        params.sizeBytes > MAX_PROVIDER_DOWNLOAD_BYTES)
    ) {
      throw new Error("plugin/provider-job-invalid:size");
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const combinedSignal = AbortSignal.any([controller.signal, signal]);
    const expectedSize =
      typeof params.sizeBytes === "number" ? params.sizeBytes : null;

    try {
      let current = isSafeHttpUrl(params.url);
      let response: Response | null = null;
      for (let redirects = 0; redirects <= 5; redirects += 1) {
        this.assertNetworkPermission(manifest, current);
        response = await fetch(current, {
          redirect: "manual",
          headers: {
            accept: "application/octet-stream",
            "user-agent": "GNF-Launcher",
          },
          signal: combinedSignal,
        });
        if (
          response.status === 301 ||
          response.status === 302 ||
          response.status === 303 ||
          response.status === 307 ||
          response.status === 308
        ) {
          const location = response.headers.get("location");
          if (!location) throw new Error("plugin/provider-download-redirect");
          current = isSafeHttpUrl(new URL(location, current).toString());
          continue;
        }
        break;
      }
      if (!response) throw new Error("plugin/provider-download-failed");
      if (!response.ok || !response.body) {
        throw new Error(`plugin/provider-download-http-${response.status}`);
      }

      const contentLength = Number(response.headers.get("content-length"));
      const totalBytes =
        expectedSize ??
        (Number.isFinite(contentLength) && contentLength >= 0
          ? contentLength
          : null);
      if (totalBytes !== null && totalBytes > MAX_PROVIDER_DOWNLOAD_BYTES) {
        throw new Error("plugin/provider-download-too-large");
      }

      await fsp.mkdir(path.dirname(destination), { recursive: true });
      const partial = `${destination}.part-${randomUUID()}`;
      const handle = await fsp.open(partial, "w");
      const hash = createHash("sha256");
      const offset = job.processedBytes;
      let processed = 0;
      let lastProgress = 0;
      let lastStatus = Date.now();
      let paused = false;
      try {
        const reader = response.body.getReader();
        for (;;) {
          combinedSignal.throwIfAborted();
          if (paused) {
            await this.waitForProviderJobResume(job.id, combinedSignal);
            paused = false;
          }
          const chunk = await reader.read();
          if (chunk.done) break;
          processed += chunk.value.byteLength;
          if (processed > MAX_PROVIDER_DOWNLOAD_BYTES) {
            throw new Error("plugin/provider-download-too-large");
          }
          hash.update(chunk.value);
          await handle.write(chunk.value);

          const now = Date.now();
          if (now - lastProgress >= PROVIDER_DOWNLOAD_PROGRESS_MS) {
            lastProgress = now;
            try {
              await this.providerJobs.reportProgress(job.id, {
                phase: "downloading",
                processedBytes: offset + processed,
                totalBytes: totalBytes === null ? null : offset + totalBytes,
              });
            } catch (error) {
              const currentJob = await this.providerJobs.get(job.id);
              if (currentJob?.status !== "paused") throw error;
              paused = true;
            }
          }
          if (now - lastStatus >= PROVIDER_DOWNLOAD_STATUS_MS) {
            lastStatus = now;
            const currentJob = await this.providerJobs.get(job.id);
            if (
              !currentJob ||
              currentJob.status === "cancelling" ||
              currentJob.status === "cancelled" ||
              currentJob.status === "interrupted" ||
              currentJob.status === "failed"
            ) {
              throw new Error("plugin/provider-job-cancelled");
            }
            if (currentJob.status === "paused") paused = true;
          }
        }
      } finally {
        await handle.close().catch(() => {});
      }
      if (paused) {
        await this.waitForProviderJobResume(job.id, combinedSignal);
      }

      const digest = hash.digest("hex");
      if (
        typeof params.sha256 === "string" &&
        digest !== params.sha256.toLowerCase()
      ) {
        await fsp.rm(partial, { force: true });
        throw new Error("plugin/provider-download-checksum");
      }
      if (expectedSize !== null && processed !== expectedSize) {
        await fsp.rm(partial, { force: true });
        throw new Error("plugin/provider-download-size");
      }

      await fsp.rename(partial, destination);
      await this.providerJobs.reportProgress(job.id, {
        phase: "downloaded",
        processedBytes: offset + processed,
        totalBytes: totalBytes === null ? null : offset + totalBytes,
      });
      return {
        path: String(params.path),
        bytes: processed,
        sha256: digest,
      };
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }

  /**
   * Extracts an archive that the same job downloaded. Output is confined to the
   * job destination, symlinks are never reported, and the plugin only receives
   * a relative file list it can turn into an install manifest.
   */
  private async extractForProvider(
    manifest: PluginManifest,
    rawParams: unknown,
    signal: AbortSignal
  ) {
    const params = (rawParams ?? {}) as {
      jobId?: unknown;
      archivePath?: unknown;
      outputPath?: unknown;
    };
    const job = await this.providerJobForPlugin(manifest, params.jobId, [
      "install",
      "update",
    ]);
    signal.throwIfAborted();
    const archivePath = this.providerJobPath(job, params.archivePath);
    const outputPath =
      params.outputPath === undefined
        ? job.destination
        : this.providerJobPath(job, params.outputPath);

    const stats = await fsp.stat(archivePath).catch(() => null);
    if (!stats?.isFile())
      throw new Error("plugin/provider-job-archive-missing");
    await this.providerJobs.reportProgress(job.id, {
      phase: "extracting",
      processedBytes: job.processedBytes,
      totalBytes: job.totalBytes,
    });
    await SevenZip.extractFile({ filePath: archivePath, outputPath });

    const files: Array<{
      path: string;
      sizeBytes: number;
      executable: boolean;
    }> = [];
    let totalBytes = 0;
    const pending = [outputPath];
    while (pending.length > 0) {
      const directory = pending.pop()!;
      const entries = await fsp.readdir(directory, { withFileTypes: true });
      for (const entry of entries) {
        const absolute = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          pending.push(absolute);
          continue;
        }
        if (!entry.isFile()) continue;
        const stat = await fsp.lstat(absolute);
        const relative = path
          .relative(job.destination, absolute)
          .split(path.sep)
          .join("/");
        if (!relative || relative.startsWith("../")) continue;
        totalBytes += stat.size;
        files.push({
          path: relative,
          sizeBytes: stat.size,
          executable:
            (stat.mode & 0o111) !== 0 ||
            /(^|\/)Contents\/MacOS\//.test(relative) ||
            /\.exe$/i.test(relative) ||
            (process.platform !== "win32" && path.extname(relative) === ""),
        });
        if (files.length > 20_000) {
          throw new Error("plugin/provider-job-too-many-files");
        }
      }
    }
    files.sort((left, right) => left.path.localeCompare(right.path));
    return {
      files,
      executableCandidates: files
        .filter((file) => file.executable)
        .map((file) => file.path),
      totalBytes,
    };
  }

  private async fetchForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest,
    signal: AbortSignal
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
        signal: AbortSignal.any([controller.signal, signal]),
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
    if (
      !safeStorage.isEncryptionAvailable() ||
      (manifest.sdkVersion >= 3 &&
        process.platform === "linux" &&
        safeStorage.getSelectedStorageBackend() === "basic_text")
    ) {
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

  private async removeCredential(
    manifest: PluginManifest,
    rawKey: unknown
  ): Promise<void> {
    this.assertCredentialAccess(manifest);
    const key = this.validateStorageKey(rawKey);
    const store = await this.readCredentialStore(manifest.id);
    delete store[key];
    await this.writeCredentialStore(manifest.id, store);
  }

  private assertItchIntegration(manifest: PluginManifest) {
    if (!this.hasPermission(manifest, "integration:itch")) {
      throw new Error("plugin/permission-denied");
    }
  }

  private assertGogIntegration(manifest: PluginManifest) {
    if (!this.hasPermission(manifest, "integration:gog")) {
      throw new Error("plugin/permission-denied");
    }
  }

  /**
   * GOG account state and installs live in the main process: the plugin only
   * decides which provider action maps to which host call, so no token or
   * filesystem handle ever reaches plugin code.
   */
  private async gogConnectedForPlugin(manifest: PluginManifest) {
    this.assertGogIntegration(manifest);
    const { getGogAccountStatus } = await import("@main/services/gog");
    const status = await getGogAccountStatus();
    return { connected: status.connected, username: status.username };
  }

  private async readGogLibraryForPlugin(manifest: PluginManifest) {
    this.assertGogIntegration(manifest);
    const { getGogProviderGames } = await import("@main/services/gog");
    return getGogProviderGames();
  }

  private async installGogForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest
  ) {
    this.assertGogIntegration(manifest);
    const objectId =
      typeof params.objectId === "string" ? params.objectId.trim() : "";
    if (!/^[1-9]\d{0,19}$/.test(objectId)) {
      throw new Error("plugin/provider-job-invalid:id");
    }
    const job = await this.providerJobForPlugin(manifest, params.jobId, [
      "install",
      "update",
    ]);
    const { installGogProduct, describeGogActionError } = await import(
      "@main/services/gog"
    );
    try {
      const record = await installGogProduct({
        productId: objectId,
        title: typeof params.title === "string" ? params.title : objectId,
        destination: job.destination,
        onProgress: (progress) => {
          if (progress.phase !== "downloading") return;
          if (progress.total === null) return;
          void this.providerJobs
            .reportProgress(job.id, {
              phase: "downloading",
              processedBytes: progress.loaded,
              totalBytes: progress.total,
            })
            .catch(() => {});
        },
      });
      return {
        installFolder: record.installFolder,
        executablePath: record.executablePath,
        version: record.version,
        sizeBytes: record.sizeBytes,
      };
    } catch (error) {
      throw new Error(describeGogActionError(error));
    }
  }

  private async uninstallGogForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest
  ) {
    this.assertGogIntegration(manifest);
    const objectId =
      typeof params.objectId === "string" ? params.objectId.trim() : "";
    if (!/^[1-9]\d{0,19}$/.test(objectId)) {
      throw new Error("plugin/provider-job-invalid:id");
    }
    await this.providerJobForPlugin(manifest, params.jobId, ["uninstall"]);
    const { uninstallGogProduct, describeGogActionError } = await import(
      "@main/services/gog"
    );
    try {
      const removed = await uninstallGogProduct({ objectId });
      return { removed };
    } catch (error) {
      throw new Error(describeGogActionError(error));
    }
  }

  private async readItchLibraryForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest,
    signal: AbortSignal
  ) {
    this.assertItchIntegration(manifest);
    if (
      typeof params.apiKey !== "string" ||
      params.apiKey.trim().length === 0 ||
      params.apiKey.length > 1_024
    ) {
      throw new Error("plugin/itch-api-key-invalid");
    }

    const { collectItchLibrarySnapshot } = await import("@main/services/itch");
    return collectItchLibrarySnapshot({
      apiKey: params.apiKey.trim(),
      signal,
    });
  }

  /**
   * itch account state and installs live in the main process: plugin code only
   * picks a provider action, so no API key or filesystem handle reaches it.
   */
  private async itchConnectedForPlugin(manifest: PluginManifest) {
    this.assertItchIntegration(manifest);
    const { getItchAccountStatus } = await import("@main/services/itch");
    const status = await getItchAccountStatus();
    return { connected: status.connected, username: status.username };
  }

  private async readItchOwnedForPlugin(manifest: PluginManifest) {
    this.assertItchIntegration(manifest);
    const { getItchProviderGames } = await import("@main/services/itch");
    return getItchProviderGames();
  }

  private async installItchForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest
  ) {
    this.assertItchIntegration(manifest);
    const objectId =
      typeof params.objectId === "string" ? params.objectId.trim() : "";
    if (!/^[1-9]\d{0,19}$/.test(objectId)) {
      throw new Error("plugin/provider-job-invalid:id");
    }
    const job = await this.providerJobForPlugin(manifest, params.jobId, [
      "install",
      "update",
    ]);
    const { installItchGame, describeItchActionError } = await import(
      "@main/services/itch"
    );
    try {
      const record = await installItchGame({
        objectId,
        title: typeof params.title === "string" ? params.title : objectId,
        destination: job.destination,
        onProgress: (progress) => {
          if (progress.phase !== "downloading") return;
          if (progress.total === null) return;
          void this.providerJobs
            .reportProgress(job.id, {
              phase: "downloading",
              processedBytes: progress.loaded,
              totalBytes: progress.total,
            })
            .catch(() => {});
        },
      });
      return {
        installFolder: record.installFolder,
        executablePath: record.executablePath,
        version: record.version,
        sizeBytes: record.sizeBytes,
      };
    } catch (error) {
      throw new Error(describeItchActionError(error));
    }
  }

  private async uninstallItchForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest
  ) {
    this.assertItchIntegration(manifest);
    const objectId =
      typeof params.objectId === "string" ? params.objectId.trim() : "";
    if (!/^[1-9]\d{0,19}$/.test(objectId)) {
      throw new Error("plugin/provider-job-invalid:id");
    }
    await this.providerJobForPlugin(manifest, params.jobId, ["uninstall"]);
    const { uninstallItchGame, describeItchActionError } = await import(
      "@main/services/itch"
    );
    try {
      const removed = await uninstallItchGame({ objectId });
      return { removed };
    } catch (error) {
      throw new Error(describeItchActionError(error));
    }
  }

  private async readRecompLauncherLibraryForPlugin(
    manifest: PluginManifest,
    params: CapabilityRequest,
    signal: AbortSignal
  ) {
    if (!this.hasPermission(manifest, "integration:recomplauncher")) {
      throw new Error("plugin/permission-denied");
    }
    const requestedPath = params.libraryPath;
    if (
      requestedPath !== undefined &&
      requestedPath !== null &&
      (typeof requestedPath !== "string" || requestedPath.length > 4_096)
    ) {
      throw new Error("plugin/recomplauncher-path-invalid");
    }
    const { getRecompLauncherLibraryPath, collectRecompLauncherGames } =
      await import("@main/services/recomplauncher");
    const libraryPath =
      (typeof requestedPath === "string" && requestedPath.trim()) ||
      (await getRecompLauncherLibraryPath());
    signal.throwIfAborted();
    const { games, skipped } = await collectRecompLauncherGames(
      { libraryPath },
      signal
    );
    return { games, skipped };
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

export const pluginService = new PluginService({
  defaultRepositoryUrl: BRAND.extensions.repositoryUrl,
  defaultPublishers: BRAND.extensions.publishers,
});
