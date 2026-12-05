/**
 * Staged install engine shared by provider integrations (GOG, itch.io).
 *
 * Download → verify → unpack into a sibling staging folder → swap. The
 * destination is never touched before the build is verified and complete, so a
 * failed install or update leaves the previous build byte-identical.
 *
 * Provider-specific wording lives in the caller's sentence map, so the engine
 * has no opinions about which store a build came from.
 */

export interface StagedInstallRecord {
  objectId: string;
  title: string;
  version: string | null;
  installFolder: string;
  executablePath: string | null;
  sizeBytes: number | null;
  installedAt: string;
}

export type StagedInstallRecords = Record<string, StagedInstallRecord>;

export interface StagedInstallProgress {
  phase: "downloading" | "verifying" | "extracting" | "installing";
  loaded: number;
  total: number | null;
  fraction: number;
}

export interface StagedInstallIo {
  download(
    url: string,
    destination: string,
    onProgress: (loaded: number, total: number | null) => void
  ): Promise<void>;
  sha256(filePath: string): Promise<string>;
  size(filePath: string): Promise<number>;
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

export type StagedInstallErrorCode =
  | "checksum-missing"
  | "checksum-mismatch"
  | "size-mismatch"
  | "no-executable"
  | "already-installed";

export type StagedInstallSentences = Record<StagedInstallErrorCode, string>;

const STAGING_SUFFIX = ".gnf-staging";
const PREVIOUS_SUFFIX = ".gnf-previous";

const isRecordObject = (
  value: unknown
): value is Omit<StagedInstallRecord, "objectId"> => {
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

/** Stored records are re-validated instead of trusted. */
export const normalizeStagedRecords = (
  raw: unknown,
  isObjectId: (key: string) => boolean
): StagedInstallRecords => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const records: StagedInstallRecords = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isObjectId(key)) continue;
    if (!isRecordObject(value)) continue;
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

export interface StagedInstallPlan {
  objectId: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  version: string | null;
  sha256: string | null;
  downloadUrl: string;
}

export interface InstallStagedOptions {
  plan: StagedInstallPlan;
  destination: string;
  workDir: string;
  records: StagedInstallRecords;
  io: StagedInstallIo;
  sentences: StagedInstallSentences;
  /**
   * A store that publishes no hash gets an exact size check instead. The
   * caller decides; GOG requires a hash, itch.io publishes sizes only.
   */
  requireChecksum?: boolean;
  replace?: boolean;
  onProgress?: (progress: StagedInstallProgress) => void;
  now?: () => Date;
}

export const installStaged = async ({
  plan,
  destination,
  workDir,
  records,
  io,
  sentences,
  requireChecksum = true,
  replace = false,
  onProgress,
  now = () => new Date(),
}: InstallStagedOptions): Promise<StagedInstallRecord> => {
  if (requireChecksum && !plan.sha256) {
    throw new Error(sentences["checksum-missing"]);
  }
  if (records[plan.objectId] && !replace) {
    throw new Error(sentences["already-installed"]);
  }

  const downloadPath = `${workDir}/${plan.fileName}`;
  const staging = `${destination}${STAGING_SUFFIX}`;
  const previous = `${destination}${PREVIOUS_SUFFIX}`;

  const cleanup = async () => {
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
    // Every provider can publish a byte size; verify it before trusting the
    // payload, then the hash when the store declares one.
    if (plan.sizeBytes > 0) {
      const actualSize = await io.size(downloadPath);
      if (actualSize !== plan.sizeBytes) {
        throw new Error(sentences["size-mismatch"]);
      }
    }
    if (plan.sha256) {
      const actual = await io.sha256(downloadPath);
      if (actual.toLowerCase() !== plan.sha256.toLowerCase()) {
        throw new Error(sentences["checksum-mismatch"]);
      }
    }

    await io.remove(staging).catch(() => {});
    onProgress?.({ phase: "extracting", loaded: 0, total: null, fraction: 0 });
    await io.extract(downloadPath, staging, (fraction) =>
      onProgress?.({
        phase: "extracting",
        loaded: 0,
        total: null,
        fraction: Math.min(Math.max(fraction, 0), 1),
      })
    );

    const executablePath = await io.findExecutable(staging);
    if (!executablePath) throw new Error(sentences["no-executable"]);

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
      if (hadPrevious) {
        await io.rename(previous, destination).catch(() => {});
      }
      throw error;
    }
    if (hadPrevious) await io.remove(previous).catch(() => {});

    const relativeExecutable = executablePath.startsWith(staging)
      ? executablePath.slice(staging.length).replace(/^[\\/]+/, "")
      : null;

    const record: StagedInstallRecord = {
      objectId: plan.objectId,
      title: plan.title,
      version: plan.version,
      installFolder: destination,
      executablePath: relativeExecutable
        ? joinPath(destination, ...relativeExecutable.split(/[\\/]/))
        : null,
      sizeBytes: plan.sizeBytes,
      installedAt: now().toISOString(),
    };
    records[plan.objectId] = record;
    await io.remove(downloadPath).catch(() => {});
    return record;
  } catch (error) {
    await cleanup();
    throw error;
  }
};

/** Kept local so the engine does not depend on a specific path module. */
const joinPath = (base: string, ...parts: string[]) => {
  const separator = base.includes("\\") ? "\\" : "/";
  const trimmed = base.replace(/[\\/]+$/, "");
  return [trimmed, ...parts].join(separator);
};

export const uninstallStaged = async ({
  objectId,
  records,
  io,
  restoreFolderTo,
}: {
  objectId: string;
  records: StagedInstallRecords;
  io: StagedInstallIo;
  /** Test seam: keeps the folder by moving it instead of deleting it. */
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

export type StagedLibraryState =
  | "not-installed"
  | "installed"
  | "update-available";

export interface StagedLibraryEntry {
  objectId: string;
  title: string;
  installed: boolean;
  executablePath: string | null;
  installFolder: string | null;
  version: string | null;
  latestVersion: string | null;
  state: StagedLibraryState;
}

/** Merges an owned catalogue with install records. */
export const mergeStagedLibrary = ({
  owned,
  records,
  latestVersions = {},
}: {
  owned: Array<{ objectId: string; title: string }>;
  records: StagedInstallRecords;
  latestVersions?: Record<string, string | null>;
}): StagedLibraryEntry[] =>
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
