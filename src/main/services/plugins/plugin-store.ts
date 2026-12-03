import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import {
  comparePluginVersions,
  parsePluginManifest,
} from "../../../shared/plugins/manifest.js";
import type {
  InstalledPlugin,
  PluginManifest,
  PluginRegistryState,
} from "../../../shared/plugins/types.js";

const REGISTRY_FILE = "registry.json";
const INSTALLED_DIR = "installed";
const ROLLBACK_DIR = "rollback";
const STAGING_DIR = "staging";

const emptyRegistry = (): PluginRegistryState => ({
  version: 1,
  allowUnsigned: false,
  plugins: {},
});

const isSafePluginId = (id: string) => /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(id);

const listFiles = async (root: string): Promise<string[]> => {
  const files: string[] = [];

  const walk = async (directory: string, relative: string) => {
    const entries = await fsp.readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0
    )) {
      const entryRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("plugin/package-symlink-not-allowed");
      }
      if (entry.isDirectory()) {
        await walk(absolute, entryRelative);
        continue;
      }
      if (!entry.isFile()) throw new Error("plugin/package-unsupported-entry");
      files.push(entryRelative);
    }
  };

  await walk(root, "");
  return files;
};

/**
 * Content-addressed package digest over every regular file. Symlinks are
 * rejected instead of followed, so a package cannot point outside its folder.
 */
export const computePluginDigest = async (root: string): Promise<string> => {
  const hash = createHash("sha256");
  for (const relative of await listFiles(root)) {
    // A signature cannot cover itself. The package digest signs every other
    // byte; signature.json is authenticated by that signature indirectly.
    if (relative === "signature.json") continue;
    const contents = await fsp.readFile(path.join(root, relative));
    hash.update(`${relative}\0${contents.length}\0`);
    hash.update(contents);
  }
  return hash.digest("hex");
};

const copyDirectory = async (source: string, destination: string) => {
  await fsp.mkdir(destination, { recursive: true });
  for (const relative of await listFiles(source)) {
    const target = path.join(destination, relative);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(path.join(source, relative), target);
  }
};

export const writeRegistry = async (
  baseDirectory: string,
  registry: PluginRegistryState
) => {
  const target = path.join(baseDirectory, REGISTRY_FILE);
  const temporary = `${target}.${randomUUID()}.tmp`;
  await fsp.mkdir(baseDirectory, { recursive: true });
  await fsp.writeFile(temporary, `${JSON.stringify(registry, null, 2)}\n`);
  await fsp.rename(temporary, target);
};

export class PluginStore {
  constructor(
    private readonly baseDirectory: string,
    private readonly registryWriter: typeof writeRegistry = writeRegistry
  ) {}

  private get installedRoot() {
    return path.join(this.baseDirectory, INSTALLED_DIR);
  }

  private get stagingRoot() {
    return path.join(this.baseDirectory, STAGING_DIR);
  }

  private get rollbackRoot() {
    return path.join(this.baseDirectory, ROLLBACK_DIR);
  }

  private pluginDirectory(id: string) {
    if (!isSafePluginId(id)) throw new Error("plugin/invalid-id");
    return path.join(this.installedRoot, id);
  }

  async readRegistry(): Promise<PluginRegistryState> {
    const target = path.join(this.baseDirectory, REGISTRY_FILE);
    try {
      const parsed = JSON.parse(await fsp.readFile(target, "utf8")) as unknown;
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        (parsed as PluginRegistryState).version !== 1
      ) {
        return emptyRegistry();
      }
      return {
        ...emptyRegistry(),
        ...(parsed as PluginRegistryState),
        plugins: {
          ...((parsed as PluginRegistryState).plugins ?? {}),
        },
      };
    } catch {
      return emptyRegistry();
    }
  }

  async setAllowUnsigned(allowUnsigned: boolean) {
    const registry = await this.readRegistry();
    await this.registryWriter(this.baseDirectory, {
      ...registry,
      allowUnsigned,
    });
  }

  async readManifest(directory: string): Promise<PluginManifest> {
    const raw = await fsp.readFile(
      path.join(directory, "manifest.json"),
      "utf8"
    );
    return parsePluginManifest(JSON.parse(raw));
  }

  /**
   * Installs or upgrades a unpacked package. The new version is staged first;
   * the previous install is kept for rollback and only replaced after the
   * staged copy has been verified completely.
   */
  async installFromDirectory(
    sourceDirectory: string,
    options: {
      now?: Date;
      trust?: InstalledPlugin["trust"];
      publisherKeyId?: string | null;
    } = {}
  ): Promise<InstalledPlugin> {
    const manifest = await this.readManifest(sourceDirectory);
    const entryPath = path.join(sourceDirectory, manifest.entry);
    if (!fs.existsSync(entryPath) || !fs.statSync(entryPath).isFile()) {
      throw new Error("plugin/entry-not-found");
    }

    const digest = await computePluginDigest(sourceDirectory);
    const registry = await this.readRegistry();
    const existing = registry.plugins[manifest.id];
    const existingDirectory = this.pluginDirectory(manifest.id);

    if (existing && fs.existsSync(existingDirectory)) {
      const current = await this.readManifest(existingDirectory);
      if (comparePluginVersions(manifest.version, current.version) < 0) {
        throw new Error("plugin/downgrade-not-allowed");
      }
    }

    await fsp.mkdir(this.stagingRoot, { recursive: true });
    const staging = path.join(this.stagingRoot, randomUUID());
    await copyDirectory(sourceDirectory, staging);

    const stagedManifest = await this.readManifest(staging);
    if (stagedManifest.id !== manifest.id) {
      await fsp.rm(staging, { recursive: true, force: true });
      throw new Error("plugin/package-changed-during-install");
    }
    if ((await computePluginDigest(staging)) !== digest) {
      await fsp.rm(staging, { recursive: true, force: true });
      throw new Error("plugin/package-changed-during-install");
    }

    const now = (options.now ?? new Date()).toISOString();
    const installedAt = existing?.installedAt ?? now;
    const trust = options.trust ?? existing?.trust ?? "unsigned";
    const publisherKeyId =
      options.publisherKeyId !== undefined
        ? options.publisherKeyId
        : (existing?.publisherKeyId ?? null);
    const nextRegistry: PluginRegistryState = {
      ...registry,
      plugins: {
        ...registry.plugins,
        [manifest.id]: {
          enabled: existing?.enabled ?? true,
          trust,
          digest,
          installedAt,
          updatedAt: now,
          publisherKeyId,
        },
      },
    };

    const rollback = path.join(this.rollbackRoot, manifest.id);
    let replacedExisting = false;
    let installedNew = false;
    try {
      await fsp.mkdir(this.installedRoot, { recursive: true });
      if (fs.existsSync(existingDirectory)) {
        await fsp.rm(rollback, { recursive: true, force: true });
        await fsp.mkdir(this.rollbackRoot, { recursive: true });
        await fsp.rename(existingDirectory, rollback);
        replacedExisting = true;
      }
      await fsp.rename(staging, existingDirectory);
      installedNew = true;
      await this.registryWriter(this.baseDirectory, nextRegistry);
    } catch (error) {
      if (installedNew) {
        await fsp
          .rm(existingDirectory, { recursive: true, force: true })
          .catch(() => {});
      }
      if (replacedExisting && fs.existsSync(rollback)) {
        await fsp.rename(rollback, existingDirectory).catch(() => {});
      }
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
      throw error;
    }

    return this.toInstalledPlugin(
      manifest,
      nextRegistry.plugins[manifest.id]!,
      existingDirectory
    );
  }

  async list(): Promise<InstalledPlugin[]> {
    const registry = await this.readRegistry();
    const plugins: InstalledPlugin[] = [];

    for (const [id, state] of Object.entries(registry.plugins)) {
      const directory = this.pluginDirectory(id);
      try {
        const manifest = await this.readManifest(directory);
        plugins.push(this.toInstalledPlugin(manifest, state, directory));
      } catch (error) {
        plugins.push({
          manifest: {
            schemaVersion: 1,
            id,
            name: id,
            version: "0.0.0",
            sdkVersion: 0,
            entry: "index.js",
            permissions: [],
          },
          enabled: false,
          trust: state.trust,
          digest: state.digest,
          installedAt: state.installedAt,
          updatedAt: state.updatedAt,
          directory,
          error: error instanceof Error ? error.message : String(error),
          publisherKeyId: state.publisherKeyId ?? null,
          canRollback: fs.existsSync(path.join(this.rollbackRoot, id)),
          activeProviders: [],
        });
      }
    }

    return plugins.sort((left, right) =>
      left.manifest.name.localeCompare(right.manifest.name)
    );
  }

  async get(id: string): Promise<InstalledPlugin | null> {
    return (
      (await this.list()).find((plugin) => plugin.manifest.id === id) ?? null
    );
  }

  /** Records the publisher key discovered during a registry migration. */
  async setPublisherKeyId(id: string, publisherKeyId: string): Promise<void> {
    const registry = await this.readRegistry();
    const existing = registry.plugins[id];
    if (!existing) throw new Error("plugin/not-installed");
    if (existing.publisherKeyId === publisherKeyId) return;
    await this.registryWriter(this.baseDirectory, {
      ...registry,
      plugins: {
        ...registry.plugins,
        [id]: { ...existing, publisherKeyId },
      },
    });
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const registry = await this.readRegistry();
    const existing = registry.plugins[id];
    if (!existing) throw new Error("plugin/not-installed");
    await this.registryWriter(this.baseDirectory, {
      ...registry,
      plugins: {
        ...registry.plugins,
        [id]: { ...existing, enabled },
      },
    });
  }

  async uninstall(id: string): Promise<void> {
    const registry = await this.readRegistry();
    if (!registry.plugins[id]) throw new Error("plugin/not-installed");
    await fsp.rm(this.pluginDirectory(id), { recursive: true, force: true });
    await fsp.rm(path.join(this.rollbackRoot, id), {
      recursive: true,
      force: true,
    });
    const nextPlugins = { ...registry.plugins };
    delete nextPlugins[id];
    await this.registryWriter(this.baseDirectory, {
      ...registry,
      plugins: nextPlugins,
    });
  }

  async rollback(id: string): Promise<InstalledPlugin> {
    const registry = await this.readRegistry();
    const state = registry.plugins[id];
    if (!state) throw new Error("plugin/not-installed");
    const current = this.pluginDirectory(id);
    const previous = path.join(this.rollbackRoot, id);
    if (!fs.existsSync(previous)) throw new Error("plugin/no-rollback");

    const retired = path.join(this.stagingRoot, `${id}-${randomUUID()}`);
    let movedCurrent = false;
    let restoredPrevious = false;
    let manifest: PluginManifest;
    let digest: string;
    const updatedAt = new Date().toISOString();
    try {
      await fsp.mkdir(this.stagingRoot, { recursive: true });
      if (fs.existsSync(current)) {
        await fsp.rename(current, retired);
        movedCurrent = true;
      }
      await fsp.rename(previous, current);
      restoredPrevious = true;
      manifest = await this.readManifest(current);
      digest = await computePluginDigest(current);

      await this.registryWriter(this.baseDirectory, {
        ...registry,
        plugins: {
          ...registry.plugins,
          [id]: {
            ...state,
            digest,
            updatedAt,
            enabled: true,
          },
        },
      });
    } catch (error) {
      // A failed registry write must leave both versions exactly where they
      // were: the current package stays installed and the rollback copy is
      // still available for a later attempt.
      if (restoredPrevious) {
        await fsp.rename(current, previous).catch(async () => {
          await fsp
            .rm(current, { recursive: true, force: true })
            .catch(() => {});
        });
      }
      if (movedCurrent && fs.existsSync(retired)) {
        await fsp.rename(retired, current).catch(() => {});
      }
      throw error;
    }
    await fsp.rm(retired, { recursive: true, force: true }).catch(() => {});

    return this.toInstalledPlugin(
      manifest,
      { ...state, digest, updatedAt, enabled: true },
      current
    );
  }

  /** Removes abandoned staging directories from interrupted installs. */
  async cleanupStaging(): Promise<void> {
    await fsp.rm(this.stagingRoot, { recursive: true, force: true });
  }

  private toInstalledPlugin(
    manifest: PluginManifest,
    state: PluginRegistryState["plugins"][string],
    directory: string
  ): InstalledPlugin {
    return {
      manifest,
      enabled: state.enabled,
      trust: state.trust,
      digest: state.digest,
      installedAt: state.installedAt,
      updatedAt: state.updatedAt,
      directory,
      error: null,
      publisherKeyId: state.publisherKeyId ?? null,
      canRollback: fs.existsSync(path.join(this.rollbackRoot, manifest.id)),
      activeProviders: [],
    };
  }
}
