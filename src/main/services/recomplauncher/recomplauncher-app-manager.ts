import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import axios from "axios";

import type {
  RecompLauncherAppProgress,
  RecompLauncherAppStatus,
  RecompLauncherInstalledStatus,
} from "@types";
import { downloadToFile } from "@main/services/download-to-file";
import { logger } from "@main/services/logger";
import { SystemPath } from "@main/services/system-path";
import { SevenZip } from "@main/services/7zip";
import {
  RECOMPLAUNCHER_RELEASES_URL,
  compareRecompLauncherVersions,
  describeUnsupportedRecompLauncherSystem,
  parseRecompLauncherReleases,
  pickLatestRecompLauncherRelease,
  type RecompLauncherRelease,
} from "./recomplauncher-release.js";
import {
  buildRecompLauncherAppStatus,
  describeRecompLauncherInstallError,
  findRecompLauncherExternalInstall,
  installRecompLauncherApp,
  readRecompLauncherInstallRecord,
  readRecompLauncherRecordFile,
  removeRecompLauncherInstall,
  type RecompLauncherInstallIo,
} from "./recomplauncher-app.js";
import { readRecompLauncherRegistryInstalls } from "./recomplauncher-external.js";

/** The GitHub API is rate limited, so a check is reused for a few minutes. */
const RELEASE_CACHE_MS = 10 * 60 * 1000;

let releaseCache:
  | { at: number; release: RecompLauncherRelease | null; error: string | null }
  | undefined;

/** Reading the uninstall registry is fast, but not free; cache it briefly. */
const REGISTRY_CACHE_MS = 30_000;
let registryCache:
  | {
      at: number;
      entries: Awaited<ReturnType<typeof readRecompLauncherRegistryInstalls>>;
    }
  | undefined;

const getRegistryInstalls = async (refresh = false) => {
  if (
    !refresh &&
    registryCache &&
    Date.now() - registryCache.at < REGISTRY_CACHE_MS
  ) {
    return registryCache.entries;
  }
  const entries = await readRecompLauncherRegistryInstalls().catch(() => []);
  registryCache = { at: Date.now(), entries };
  return entries;
};

export const getRecompLauncherInstallDir = () =>
  path.join(SystemPath.getPath("userData"), "recomplauncher");

export const getRecompLauncherWorkDir = () =>
  path.join(SystemPath.getPath("userData"), "recomplauncher-downloads");

export const isRecompLauncherSystemSupported = (
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
) => {
  if (platform === "win32") return true;
  return platform === "linux" && arch === "x64";
};

const sha256File = (filePath: string) =>
  new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });

export const createRecompLauncherInstallIo = (): RecompLauncherInstallIo => ({
  download: async (url, destination, onProgress) => {
    await downloadToFile(url, destination, (loaded, total) => {
      onProgress(loaded, total);
    });
  },
  verifyChecksum: async (filePath, expected) => {
    if (!expected) throw new Error("recomplauncher/checksum-missing");
    const actual = await sha256File(filePath);
    if (actual !== expected.toLowerCase()) {
      logger.warn(
        `[recomplauncher] checksum mismatch: expected ${expected}, got ${actual}`
      );
      throw new Error("recomplauncher/checksum-mismatch");
    }
  },
  extractInstaller: async (archivePath, outputDir, onProgress) => {
    await SevenZip.extractFile(
      { filePath: archivePath, outputPath: outputDir },
      (progress) => onProgress((progress.percent ?? 0) / 100)
    );
  },
  copy: (from, to) => fsp.copyFile(from, to),
  chmod: (filePath, mode) => fsp.chmod(filePath, mode),
});

const fetchLatestRelease = async (): Promise<{
  release: RecompLauncherRelease | null;
  error: string | null;
}> => {
  if (!isRecompLauncherSystemSupported()) {
    return { release: null, error: null };
  }
  try {
    const response = await axios.get(
      process.env.GNF_RECOMPLAUNCHER_RELEASES_URL?.trim() ||
        RECOMPLAUNCHER_RELEASES_URL,
      {
        headers: {
          "User-Agent": "GNF-Launcher",
          Accept: "application/vnd.github+json",
        },
        timeout: 20_000,
      }
    );
    const release = pickLatestRecompLauncherRelease(
      parseRecompLauncherReleases(response.data)
    );
    if (!release) {
      return {
        release: null,
        error:
          "No RecompLauncher release currently includes a build for this system. Try again later.",
      };
    }
    return { release, error: null };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    logger.warn("[recomplauncher] release check failed", code ?? error);
    return {
      release: null,
      error:
        code === "ETIMEDOUT" || code === "ECONNRESET" || code === "ENOTFOUND"
          ? "RecompLauncher's releases could not be reached. Check the connection and try again."
          : "GitHub did not answer the RecompLauncher release check. Try again in a few minutes.",
    };
  }
};

const resolveLatestRelease = async (refresh: boolean) => {
  const cached = releaseCache;
  if (!refresh && cached && Date.now() - cached.at < RELEASE_CACHE_MS) {
    return { release: cached.release, error: cached.error };
  }
  const result = await fetchLatestRelease();
  releaseCache = { at: Date.now(), ...result };
  return result;
};

/**
 * Local install state for surfaces that only need to know whether the app is
 * there. It never calls GitHub, so Home and other summaries cannot hang on a
 * release check; the Integrations card uses `getRecompLauncherAppStatus` when
 * it needs the latest version and update state.
 */
export const getRecompLauncherInstalledStatus =
  async (): Promise<RecompLauncherInstalledStatus> => {
    const installDir = getRecompLauncherInstallDir();
    const installed = await readRecompLauncherInstallRecord(installDir);
    const external =
      installed === null
        ? await findRecompLauncherExternalInstall({
            managedInstallDir: installDir,
            registryInstalls: await getRegistryInstalls(),
          })
        : null;

    return {
      supported: isRecompLauncherSystemSupported(),
      installedVersion: installed?.record.version ?? null,
      external: external !== null,
    };
  };

export const getRecompLauncherAppStatus = async ({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<RecompLauncherAppStatus> => {
  const installDir = getRecompLauncherInstallDir();
  const installed = await readRecompLauncherInstallRecord(installDir);
  const record = installed
    ? installed.record
    : await readRecompLauncherRecordFile(installDir);
  const supported = isRecompLauncherSystemSupported();
  const external =
    installed === null
      ? await findRecompLauncherExternalInstall({
          managedInstallDir: installDir,
          registryInstalls: await getRegistryInstalls(refresh),
        })
      : null;
  const { release, error } = await resolveLatestRelease(refresh);

  return buildRecompLauncherAppStatus({
    installed,
    external,
    managedRecordPresent: record !== null,
    installDir,
    latestVersion: release?.version ?? null,
    releaseError: error,
    supported,
  });
};

export const installLatestRecompLauncher = async ({
  onProgress,
}: {
  onProgress?: (progress: RecompLauncherAppProgress) => void;
} = {}): Promise<RecompLauncherAppStatus> => {
  const platform = process.platform;
  if (!isRecompLauncherSystemSupported()) {
    throw new Error(
      describeUnsupportedRecompLauncherSystem(platform, process.arch)
    );
  }

  // A copy installed by RecompLauncher itself is used as-is. Installing here
  // would duplicate it and could put an older build beside a newer one.
  const installDir = getRecompLauncherInstallDir();
  const managed = await readRecompLauncherInstallRecord(installDir);
  if (!managed) {
    const external = await findRecompLauncherExternalInstall({
      managedInstallDir: installDir,
      registryInstalls: await getRegistryInstalls(),
    });
    if (external) {
      throw new Error(`recomplauncher/external-install:${external.root}`);
    }
  }

  onProgress?.({
    phase: "checking",
    loaded: 0,
    total: null,
    fraction: 0,
    version: null,
  });
  const { release, error } = await resolveLatestRelease(true).catch(() => ({
    release: null,
    error:
      "GitHub did not answer the RecompLauncher release check. Try again in a few minutes.",
  }));

  if (!release) {
    const reason =
      error ??
      "RecompLauncher has no published build that can be installed on this system right now.";
    onProgress?.({
      phase: "error",
      loaded: 0,
      total: null,
      fraction: 0,
      version: null,
      message: reason,
    });
    throw new Error(reason);
  }

  if (
    managed &&
    compareRecompLauncherVersions(release.version, managed.record.version) < 0
  ) {
    const message = `The newest published release (v${release.version}) is older than the installed v${managed.record.version}; GNF will not downgrade it. Try again when the release feed catches up.`;
    onProgress?.({
      phase: "error",
      loaded: 0,
      total: null,
      fraction: 0,
      version: release.version,
      message,
    });
    throw new Error("recomplauncher/downgrade");
  }

  try {
    const record = await installRecompLauncherApp({
      release,
      installDir: getRecompLauncherInstallDir(),
      workDir: getRecompLauncherWorkDir(),
      platform,
      io: createRecompLauncherInstallIo(),
      onProgress: (progress) =>
        onProgress?.({
          ...progress,
          version: release.version,
        }),
    });
    logger.info(
      `[recomplauncher] installed ${record.version} from ${record.assetName}`
    );
    onProgress?.({
      phase: "done",
      loaded: 0,
      total: null,
      fraction: 1,
      version: record.version,
    });
  } catch (installError) {
    const message = describeRecompLauncherInstallError(installError, platform);
    logger.warn(`[recomplauncher] install failed: ${message}`);
    onProgress?.({
      phase: "error",
      loaded: 0,
      total: null,
      fraction: 0,
      version: release.version,
      message,
    });
    throw new Error(message);
  }

  return getRecompLauncherAppStatus({ refresh: false });
};

/** The executable the card's Open action should start; local reads only. */
export const getRecompLauncherExecutablePath = async (): Promise<
  string | null
> => {
  const installDir = getRecompLauncherInstallDir();
  const installed = await readRecompLauncherInstallRecord(installDir);
  if (installed) return installed.executablePath;
  const external = await findRecompLauncherExternalInstall({
    managedInstallDir: installDir,
    registryInstalls: await getRegistryInstalls(),
  });
  return external?.executablePath ?? null;
};

/**
 * Removes GNF's managed copy. An external installation is never touched:
 * `removeRecompLauncherInstall` only acts when GNF's own record exists.
 */
export const removeRecompLauncherApp =
  async (): Promise<RecompLauncherAppStatus> => {
    const installDir = getRecompLauncherInstallDir();
    const workDir = getRecompLauncherWorkDir();
    const removed = await removeRecompLauncherInstall({ installDir, workDir });
    if (removed) logger.info("[recomplauncher] removed the managed copy");
    return getRecompLauncherAppStatus({ refresh: false });
  };

/** Test seam: forget the cached release so a check runs again. */
export const resetRecompLauncherReleaseCache = () => {
  releaseCache = undefined;
};
