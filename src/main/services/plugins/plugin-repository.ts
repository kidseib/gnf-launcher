import { createHash, randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { comparePluginVersions } from "../../../shared/plugins/manifest.js";
import {
  assertPluginCompatible,
  parsePluginRepositoryIndex,
  parseTrustedRepositoryUrl,
} from "../../../shared/plugins/repository.js";
import type {
  InstalledPlugin,
  PluginRepositoryIndex,
  PluginRepositoryIndexEntry,
  PluginRepositoryInstallOptions,
  PluginRepositorySource,
} from "../../../shared/plugins/types.js";

const CONFIG_FILE = "repositories.json";
const DEFAULT_SEEDS_FILE = "seeded-repositories.json";
const MAX_REPOSITORIES = 20;
const MAX_INDEX_BYTES = 2 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;
const INDEX_TTL_MS = 2 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;

interface RepositoryConfig {
  version: 1;
  urls: string[];
}

export interface PluginRepositoryServiceOptions {
  baseDirectory: string;
  currentVersion: string;
  listInstalled: () => Promise<InstalledPlugin[]>;
  installPackage: (
    packagePath: string,
    options: {
      expectedManifest: PluginRepositoryInstallOptions;
      requireVerified: true;
    }
  ) => Promise<InstalledPlugin>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  /**
   * Repository shipped with the product. It is added to a profile once; a
   * later deliberate removal is recorded and never undone by a restart.
   */
  defaultRepositoryUrl?: string;
}

const parseConfig = (value: unknown): RepositoryConfig => {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    (value as RepositoryConfig).version !== 1 ||
    !Array.isArray((value as RepositoryConfig).urls)
  ) {
    return { version: 1, urls: [] };
  }
  const urls = (value as RepositoryConfig).urls
    .filter((url): url is string => typeof url === "string")
    .slice(0, MAX_REPOSITORIES);
  return { version: 1, urls: [...new Set(urls)] };
};

export class PluginRepositoryService {
  private readonly baseDirectory: string;
  private readonly currentVersion: string;
  private readonly listInstalled: () => Promise<InstalledPlugin[]>;
  private readonly installPackage: PluginRepositoryServiceOptions["installPackage"];
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly defaultRepositoryUrl: string | null;
  private readonly cache = new Map<
    string,
    { index: PluginRepositoryIndex; fetchedAt: Date }
  >();

  constructor(options: PluginRepositoryServiceOptions) {
    this.baseDirectory = options.baseDirectory;
    this.currentVersion = options.currentVersion;
    this.listInstalled = options.listInstalled;
    this.installPackage = options.installPackage;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? (() => new Date());
    this.defaultRepositoryUrl = options.defaultRepositoryUrl
      ? parseTrustedRepositoryUrl(options.defaultRepositoryUrl).toString()
      : null;
  }

  private get configPath() {
    return path.join(this.baseDirectory, CONFIG_FILE);
  }

  private get defaultSeedsPath() {
    return path.join(this.baseDirectory, DEFAULT_SEEDS_FILE);
  }

  private async readDefaultSeeds(): Promise<string[]> {
    try {
      const value = JSON.parse(
        await fsp.readFile(this.defaultSeedsPath, "utf8")
      );
      if (
        typeof value === "object" &&
        value !== null &&
        Array.isArray((value as { urls?: unknown }).urls)
      ) {
        return (value as { urls: unknown[] }).urls.filter(
          (url): url is string => typeof url === "string"
        );
      }
    } catch {
      // A missing or unreadable marker is treated as "not seeded yet".
    }
    return [];
  }

  private async writeDefaultSeeds(urls: string[]): Promise<void> {
    await fsp.mkdir(this.baseDirectory, { recursive: true });
    const target = this.defaultSeedsPath;
    const temporary = `${target}.${randomUUID()}.tmp`;
    await fsp.writeFile(
      temporary,
      `${JSON.stringify({ version: 1, urls: [...new Set(urls)] }, null, 2)}\n`
    );
    await fsp.rename(temporary, target);
  }

  /**
   * Adds the product repository to a profile exactly once. The marker is
   * written even when the repository is already configured, so a profile that
   * removed it on purpose keeps that choice across updates.
   */
  private async ensureDefaultRepository(): Promise<void> {
    if (!this.defaultRepositoryUrl) return;
    const applied = await this.readDefaultSeeds();
    if (applied.includes(this.defaultRepositoryUrl)) return;

    const config = await this.readConfig();
    if (!config.urls.includes(this.defaultRepositoryUrl)) {
      await this.writeConfig({
        version: 1,
        urls: [...config.urls, this.defaultRepositoryUrl],
      });
    }
    await this.writeDefaultSeeds([...applied, this.defaultRepositoryUrl]);
  }

  private async readConfig(): Promise<RepositoryConfig> {
    try {
      return parseConfig(
        JSON.parse(await fsp.readFile(this.configPath, "utf8"))
      );
    } catch {
      return { version: 1, urls: [] };
    }
  }

  private async writeConfig(config: RepositoryConfig) {
    await fsp.mkdir(this.baseDirectory, { recursive: true });
    const target = this.configPath;
    const temporary = `${target}.${randomUUID()}.tmp`;
    await fsp.writeFile(
      temporary,
      `${JSON.stringify(
        {
          version: 1,
          urls: [...new Set(config.urls)].slice(0, MAX_REPOSITORIES),
        },
        null,
        2
      )}\n`
    );
    await fsp.rename(temporary, target);
  }

  async listRepositories(): Promise<PluginRepositorySource[]> {
    await this.ensureDefaultRepository();
    const config = await this.readConfig();
    return Promise.all(config.urls.map((url) => this.getRepository(url)));
  }

  async addRepository(rawUrl: string): Promise<PluginRepositorySource[]> {
    await this.ensureDefaultRepository();
    const url = parseTrustedRepositoryUrl(rawUrl).toString();
    const config = await this.readConfig();
    if (!config.urls.includes(url) && config.urls.length >= MAX_REPOSITORIES) {
      throw new Error("plugin/repository-limit");
    }
    if (!config.urls.includes(url)) {
      await this.writeConfig({ version: 1, urls: [...config.urls, url] });
    }
    this.cache.delete(url);
    return this.listRepositories();
  }

  async removeRepository(rawUrl: string): Promise<PluginRepositorySource[]> {
    await this.ensureDefaultRepository();
    const url = parseTrustedRepositoryUrl(rawUrl).toString();
    const config = await this.readConfig();
    await this.writeConfig({
      version: 1,
      urls: config.urls.filter((entry) => entry !== url),
    });
    this.cache.delete(url);
    return this.listRepositories();
  }

  async refreshRepositories(): Promise<PluginRepositorySource[]> {
    this.cache.clear();
    return this.listRepositories();
  }

  async getRepository(
    rawUrl: string,
    options: { force?: boolean } = {}
  ): Promise<PluginRepositorySource> {
    const url = parseTrustedRepositoryUrl(rawUrl).toString();
    const cached = this.cache.get(url);
    if (
      !options.force &&
      cached &&
      this.now().getTime() - cached.fetchedAt.getTime() < INDEX_TTL_MS
    ) {
      return {
        url,
        index: cached.index,
        error: null,
        fetchedAt: cached.fetchedAt.toISOString(),
      };
    }

    try {
      const index = await this.fetchIndex(url);
      const fetchedAt = this.now();
      this.cache.set(url, { index, fetchedAt });
      return {
        url,
        index,
        error: null,
        fetchedAt: fetchedAt.toISOString(),
      };
    } catch (error) {
      return {
        url,
        index: null,
        error:
          error instanceof Error
            ? error.message
            : "plugin/repository-fetch-failed",
        fetchedAt: null,
      };
    }
  }

  async install(
    rawUrl: string,
    pluginId: string,
    approvedPermissions: readonly string[],
    approvedEntry: { version: string; sha256: string }
  ): Promise<InstalledPlugin> {
    const repositoryUrl = parseTrustedRepositoryUrl(rawUrl);
    const source = await this.getRepository(rawUrl, { force: true });
    if (!source.index) {
      throw new Error(source.error ?? "plugin/repository-fetch-failed");
    }
    const entry = source.index.plugins.find(
      (candidate) => candidate.id === pluginId
    );
    if (!entry) throw new Error("plugin/repository-plugin-not-found");
    assertPluginCompatible(entry, this.currentVersion);
    // The user approved a concrete catalogue entry. If the repository changed
    // version or bytes between the catalogue render and this install, refuse
    // rather than silently installing something the user did not review.
    if (
      entry.version !== approvedEntry.version ||
      entry.sha256 !== approvedEntry.sha256
    ) {
      throw new Error("plugin/repository-approval-stale");
    }
    // A remote HTTPS index must not be able to make Hydra probe a loopback or
    // plaintext service. HTTPS indexes may only link HTTPS packages.
    if (
      repositoryUrl.protocol === "https:" &&
      new URL(entry.downloadUrl).protocol !== "https:"
    ) {
      throw new Error("plugin/repository-https-required");
    }

    const approved = new Set(approvedPermissions);
    if (
      approved.size !== entry.permissions.length ||
      entry.permissions.some((permission) => !approved.has(permission))
    ) {
      throw new Error("plugin/repository-permissions-not-approved");
    }

    const installed = (await this.listInstalled()).find(
      (plugin) => plugin.manifest.id === entry.id
    );
    if (
      installed &&
      comparePluginVersions(entry.version, installed.manifest.version) < 0
    ) {
      throw new Error("plugin/downgrade-not-allowed");
    }

    const packagePath = await this.downloadPackage(entry);
    try {
      return await this.installPackage(packagePath, {
        expectedManifest: {
          id: entry.id,
          version: entry.version,
          sdkVersion: entry.sdkVersion,
          permissions: entry.permissions,
          ...(entry.publisherKeyId
            ? { publisherKeyId: entry.publisherKeyId }
            : {}),
        },
        requireVerified: true,
      });
    } finally {
      await fsp.rm(packagePath, { force: true }).catch(() => {});
    }
  }

  private async fetchIndex(url: string): Promise<PluginRepositoryIndex> {
    const response = await this.fetchWithTimeout(url, {
      headers: { accept: "application/json" },
      redirect: "error",
    });
    if (!response.ok) throw new Error("plugin/repository-fetch-failed");
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_INDEX_BYTES) {
      throw new Error("plugin/repository-index-too-large");
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.byteLength > MAX_INDEX_BYTES) {
      throw new Error("plugin/repository-index-too-large");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.toString("utf8"));
    } catch {
      throw new Error("plugin/repository-index-invalid");
    }
    return parsePluginRepositoryIndex(parsed);
  }

  private async downloadPackage(
    entry: PluginRepositoryIndexEntry
  ): Promise<string> {
    const response = await this.fetchWithTimeout(entry.downloadUrl, {
      redirect: "error",
    });
    if (!response.ok) throw new Error("plugin/repository-download-failed");
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_PACKAGE_BYTES) {
      throw new Error("plugin/repository-package-too-large");
    }
    const packageBytes = Buffer.from(await response.arrayBuffer());
    if (packageBytes.byteLength > MAX_PACKAGE_BYTES) {
      throw new Error("plugin/repository-package-too-large");
    }
    const actual = createHash("sha256").update(packageBytes).digest("hex");
    if (actual !== entry.sha256) {
      throw new Error("plugin/repository-integrity-mismatch");
    }

    const temporary = path.join(
      os.tmpdir(),
      `gnf-plugin-${randomUUID()}.gnfplugin`
    );
    await fsp.writeFile(temporary, packageBytes, { mode: 0o600 });
    return temporary;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit
  ): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      return await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
    } catch {
      throw new Error("plugin/repository-unreachable");
    } finally {
      clearTimeout(timeout);
    }
  }
}
