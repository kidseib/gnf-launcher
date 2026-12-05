/**
 * GOG install engine.
 *
 * The same staged-swap shape as the RecompLauncher installer: download, verify,
 * unpack into a sibling staging folder, then swap. The destination is never
 * touched before the build is verified and complete, so a failed install or
 * update leaves the previous build byte-identical.
 */

import path from "node:path";

import {
  GogError,
  describeGogError,
  describeGogErrorCode,
  type GogErrorCode,
} from "./gog-api.js";

export interface GogInstallRecord {
  objectId: string;
  title: string;
  version: string | null;
  installFolder: string;
  executablePath: string | null;
  sizeBytes: number | null;
  installedAt: string;
}

export type GogInstallRecords = Record<string, GogInstallRecord>;

export interface GogInstallProgress {
  phase: "downloading" | "verifying" | "extracting" | "installing";
  loaded: number;
  total: number | null;
  fraction: number;
}

export interface GogInstallIo {
  download(
    url: string,
    destination: string,
    onProgress: (loaded: number, total: number | null) => void
  ): Promise<void>;
  sha256(filePath: string): Promise<string>;
  extract(
    archivePath: string,
    outputDir: string,
    onProgress: (fraction: number) => void
  ): Promise<void>;
  remove(target: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  exists(target: string): Promise<boolean>;
  findExecutable(directory: string): Promise<string | null>;
}

const sentence = (code: GogErrorCode) =>
  new GogError(code, describeGogErrorCode(code));

const STAGING_SUFFIX = ".gnf-staging";
const PREVIOUS_SUFFIX = ".gnf-previous";

const isRecord = (
  value: unknown
): value is Omit<GogInstallRecord, "objectId"> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.title === "string" &&
    typeof record.installFolder === "string" &&
    record.installFolder.length > 0 &&
    (record.version === null || typeof record.version === "string") &&
    (record.executablePath === null ||
      typeof record.executablePath === "string") &&
    typeof record.installedAt === "string"
  );
};

export const normalizeGogInstallRecords = (raw: unknown): GogInstallRecords => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const records: GogInstallRecords = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[1-9]\d{0,19}$/.test(key)) continue;
    if (!isRecord(value)) continue;
    records[key] = {
      objectId: key,
      title: value.title,
      version: value.version ?? null,
      installFolder: value.installFolder,
      executablePath: value.executablePath ?? null,
      sizeBytes:
        typeof value.sizeBytes === "number" && Number.isFinite(value.sizeBytes)
          ? value.sizeBytes
          : null,
      installedAt: value.installedAt,
    };
  }
  return records;
};

export interface GogInstallPlanLike {
  productId: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  version: string | null;
  sha256: string | null;
  downloadUrl: string;
}

export interface InstallGogGameOptions {
  plan: GogInstallPlanLike;
  destination: string;
  workDir: string;
  records: GogInstallRecords;
  io: GogInstallIo;
  /** Set for an update: the existing install is replaced in place. */
  replace?: boolean;
  onProgress?: (progress: GogInstallProgress) => void;
  now?: () => Date;
}

/** The install record the library and the card read back. */
export const installGogGame = async ({
  plan,
  destination,
  workDir,
  records,
  io,
  replace = false,
  onProgress,
  now = () => new Date(),
}: InstallGogGameOptions): Promise<GogInstallRecord> => {
  if (!plan.sha256) throw sentence("gog/checksum-missing");
  const existing = records[plan.productId];
  if (existing && !replace) throw sentence("gog/already-installed");

  const downloadPath = `${workDir}/${plan.fileName}`;
  const staging = `${destination}${STAGING_SUFFIX}`;
  const previous = `${destination}${PREVIOUS_SUFFIX}`;

  const cleanupStaging = async () => {
    await io.remove(staging).catch(() => {});
    await io.remove(downloadPath).catch(() => {});
  };

  try {
    onProgress?.({
      phase: "downloading",
      loaded: 0,
      total: plan.sizeBytes,
      fraction: 0,
    });
    await io.download(plan.downloadUrl, downloadPath, (loaded, total) => {
      const size = total ?? plan.sizeBytes;
      onProgress?.({
        phase: "downloading",
        loaded,
        total: size,
        fraction: size > 0 ? Math.min(loaded / size, 1) : 0,
      });
    });

    onProgress?.({
      phase: "verifying",
      loaded: plan.sizeBytes,
      total: plan.sizeBytes,
      fraction: 1,
    });
    const actual = await io.sha256(downloadPath);
    if (actual.toLowerCase() !== plan.sha256.toLowerCase()) {
      throw sentence("gog/checksum-mismatch");
    }

    await io.remove(staging).catch(() => {});
    onProgress?.({
      phase: "extracting",
      loaded: 0,
      total: null,
      fraction: 0,
    });
    await io.extract(downloadPath, staging, (fraction) =>
      onProgress?.({
        phase: "extracting",
        loaded: 0,
        total: null,
        fraction: Math.min(Math.max(fraction, 0), 1),
      })
    );

    const executablePath = await io.findExecutable(staging);
    if (!executablePath) throw sentence("gog/no-executable");

    onProgress?.({
      phase: "installing",
      loaded: plan.sizeBytes,
      total: plan.sizeBytes,
      fraction: 1,
    });

    const hadPrevious = await io.exists(destination);
    if (hadPrevious) {
      await io.remove(previous).catch(() => {});
      await io.rename(destination, previous);
    }
    try {
      await io.rename(staging, destination);
    } catch (error) {
      // Put the old build back exactly where it was.
      if (hadPrevious) {
        await io.rename(previous, destination).catch(() => {});
      }
      throw error;
    }
    if (hadPrevious) await io.remove(previous).catch(() => {});

    const relativeExecutable = executablePath.startsWith(staging)
      ? executablePath.slice(staging.length).replace(/^[\\/]+/, "")
      : null;

    const record: GogInstallRecord = {
      objectId: plan.productId,
      title: plan.title,
      version: plan.version,
      installFolder: destination,
      executablePath: relativeExecutable
        ? path.join(destination, ...relativeExecutable.split(/[\\/]/))
        : null,
      sizeBytes: plan.sizeBytes,
      installedAt: now().toISOString(),
    };
    records[plan.productId] = record;
    await io.remove(downloadPath).catch(() => {});
    return record;
  } catch (error) {
    await cleanupStaging();
    throw error;
  }
};

export const uninstallGogGame = async ({
  objectId,
  records,
  io,
  restoreFolderTo,
}: {
  objectId: string;
  records: GogInstallRecords;
  io: GogInstallIo;
  /** Test seam: keeps the folder instead of deleting it. */
  restoreFolderTo?: string;
}): Promise<boolean> => {
  const record = records[objectId];
  if (!record) return false;
  if (restoreFolderTo) {
    await io.remove(restoreFolderTo).catch(() => {});
    await io.rename(record.installFolder, restoreFolderTo);
  } else {
    await io.remove(record.installFolder).catch(() => {});
  }
  delete records[objectId];
  return true;
};

export type GogLibraryGameState =
  | "not-installed"
  | "installed"
  | "update-available";

export interface GogLibraryEntry {
  objectId: string;
  title: string;
  installed: boolean;
  executablePath: string | null;
  installFolder: string | null;
  version: string | null;
  latestVersion: string | null;
  state: GogLibraryGameState;
}

/**
 * Merges the owned catalogue with the install records. `latestVersions` is only
 * populated for games that are installed, so a first import does not spend a
 * request per owned game.
 */
export const mergeGogLibrary = ({
  owned,
  records,
  latestVersions = {},
}: {
  owned: Array<{ objectId: string; title: string }>;
  records: GogInstallRecords;
  latestVersions?: Record<string, string | null>;
}): GogLibraryEntry[] =>
  owned.map((game) => {
    const record = records[game.objectId];
    const latestVersion = latestVersions[game.objectId] ?? null;
    const updateAvailable = Boolean(
      record?.version && latestVersion && record.version !== latestVersion
    );
    return {
      objectId: game.objectId,
      title: game.title,
      installed: Boolean(record),
      executablePath: record?.executablePath ?? null,
      installFolder: record?.installFolder ?? null,
      version: record?.version ?? null,
      latestVersion,
      state: !record
        ? "not-installed"
        : updateAvailable
          ? "update-available"
          : "installed",
    };
  });

export const describeGogInstallError = (error: unknown) =>
  describeGogError(error);
