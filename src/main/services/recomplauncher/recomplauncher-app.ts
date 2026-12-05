import fsp from "node:fs/promises";
import type { Dirent } from "node:fs";
import path from "node:path";

import type {
  RecompLauncherAppStatus,
  RecompLauncherArchiveKind,
} from "@types";
import {
  RECOMPLAUNCHER_PROJECT_URL,
  compareRecompLauncherVersions,
  describeUnsupportedRecompLauncherSystem,
  type RecompLauncherRelease,
} from "./recomplauncher-release.js";

export const RECOMPLAUNCHER_RECORD_FILE = "gnf-recomplauncher.json";
export const RECOMPLAUNCHER_EXECUTABLE_NAME = "recomplauncher.exe";
export const RECOMPLAUNCHER_APPIMAGE_NAME = "RecompLauncher.AppImage";

/** Written inside the install folder, so state survives a restart and a move. */
export interface RecompLauncherInstallRecord {
  version: string;
  installedAt: string;
  assetName: string;
  sha256: string | null;
  archive: RecompLauncherArchiveKind;
  sourceUrl: string;
  /** Path relative to the install folder. */
  executable: string;
}

export interface RecompLauncherInstallIo {
  download: (
    url: string,
    destination: string,
    onProgress: (loaded: number, total: number | null) => void
  ) => Promise<void>;
  /** Throws `recomplauncher/checksum-mismatch` when the file differs. */
  verifyChecksum: (filePath: string, expected: string | null) => Promise<void>;
  extractInstaller: (
    archivePath: string,
    outputDir: string,
    onProgress: (fraction: number) => void
  ) => Promise<void>;
  copy: (from: string, to: string) => Promise<void>;
  chmod: (filePath: string, mode: number) => Promise<void>;
}

export interface RecompLauncherInstallProgress {
  phase: "downloading" | "extracting" | "installing";
  loaded: number;
  total: number | null;
  fraction: number;
}

const NTFS_IN_USE = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"]);

const errorCode = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
};

const skipDirectory = (name: string) => name.startsWith("$");

/**
 * The NSIS installer ships `recomplauncher.exe` at the archive root next to its
 * own `$PLUGINSDIR`. Older builds nested the payload, so search a few levels
 * and take the shallowest match instead of assuming a layout.
 */
export const findRecompLauncherExecutable = async (
  directory: string,
  fileName: string,
  depth = 0
): Promise<string | null> => {
  if (depth > 3) return null;
  let entries: Dirent[];
  try {
    entries = await fsp.readdir(directory, { withFileTypes: true });
  } catch {
    return null;
  }

  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
  const match = files.find(
    (name) => name.toLowerCase() === fileName.toLowerCase()
  );
  if (match) return path.join(directory, match);

  for (const entry of entries) {
    if (!entry.isDirectory() || skipDirectory(entry.name)) continue;
    const found = await findRecompLauncherExecutable(
      path.join(directory, entry.name),
      fileName,
      depth + 1
    );
    if (found) return found;
  }
  return null;
};

export interface RecompLauncherExternalInstall {
  /** Folder that holds the executable; never GNF's managed folder. */
  root: string;
  executablePath: string;
  /** From the uninstall registry when available; null for a bare folder. */
  version: string | null;
}

const isInside = (parent: string, child: string) => {
  const relative = path.relative(parent, child);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
};

/**
 * A copy installed by RecompLauncher's own installer is used as-is: GNF never
 * duplicates it or writes into its folder. `RECOMPLAUNCHER_APP_DIR` covers
 * portable builds and lets the lifecycle test point at a fixture.
 */
export const findRecompLauncherExternalInstall = async ({
  platform = process.platform,
  env = process.env,
  managedInstallDir = null,
  registryInstalls = [],
}: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  managedInstallDir?: string | null;
  registryInstalls?: { root: string; version: string | null }[];
} = {}): Promise<RecompLauncherExternalInstall | null> => {
  const executableName =
    platform === "win32"
      ? RECOMPLAUNCHER_EXECUTABLE_NAME
      : RECOMPLAUNCHER_APPIMAGE_NAME;
  const candidates: { root: string; version: string | null }[] = [];

  // An explicit folder replaces autodetection, so a portable setup or test can
  // say exactly which copy exists without also finding a system-wide one.
  const override = env.RECOMPLAUNCHER_APP_DIR?.trim();
  if (override) {
    candidates.push({ root: path.resolve(override), version: null });
  } else {
    for (const entry of registryInstalls) {
      candidates.push({ root: entry.root, version: entry.version });
    }
    if (platform === "win32") {
      if (env.LOCALAPPDATA) {
        candidates.push(
          {
            root: path.join(env.LOCALAPPDATA, "Programs", "RecompLauncher"),
            version: null,
          },
          {
            root: path.join(env.LOCALAPPDATA, "RecompLauncher"),
            version: null,
          }
        );
      }
      if (env.ProgramFiles) {
        candidates.push({
          root: path.join(env.ProgramFiles, "RecompLauncher"),
          version: null,
        });
      }
    } else if (platform === "linux") {
      if (env.HOME) {
        candidates.push({
          root: path.join(env.HOME, ".local", "bin"),
          version: null,
        });
      }
      candidates.push({ root: "/opt/RecompLauncher", version: null });
    }
  }

  for (const candidate of candidates) {
    let root = candidate.root;
    try {
      const stat = await fsp.stat(candidate.root);
      if (stat.isFile()) {
        if (
          path.basename(candidate.root).toLowerCase() !==
          executableName.toLowerCase()
        ) {
          continue;
        }
        root = path.dirname(candidate.root);
      } else if (!stat.isDirectory()) {
        continue;
      }
    } catch {
      continue;
    }

    if (managedInstallDir && isInside(managedInstallDir, root)) continue;
    const executablePath = await findRecompLauncherExecutable(
      root,
      executableName
    );
    if (executablePath) {
      return { root, executablePath, version: candidate.version };
    }
  }

  return null;
};

/**
 * Downloads, verifies and stages a release, then swaps it into place. Nothing
 * in the install folder is touched until a complete, verified build is staged,
 * so a failed download, checksum or extraction always leaves the previous
 * install exactly as it was.
 */
export const installRecompLauncherApp = async ({
  release,
  installDir,
  workDir,
  platform,
  io,
  onProgress,
  now = () => new Date(),
}: {
  release: RecompLauncherRelease;
  installDir: string;
  workDir: string;
  platform: NodeJS.Platform;
  io: RecompLauncherInstallIo;
  onProgress?: (progress: RecompLauncherInstallProgress) => void;
  now?: () => Date;
}): Promise<RecompLauncherInstallRecord> => {
  const executableName =
    platform === "win32"
      ? RECOMPLAUNCHER_EXECUTABLE_NAME
      : RECOMPLAUNCHER_APPIMAGE_NAME;

  const stagingDir = path.join(workDir, `staging-${release.version}`);
  const archivePath = path.join(
    workDir,
    `${release.asset.name.replace(/[^\w.-]+/g, "-")}.download`
  );
  const previousDir = path.join(workDir, `previous-${Date.now()}`);

  await fsp.mkdir(workDir, { recursive: true });
  await fsp.rm(stagingDir, { recursive: true, force: true });
  await fsp.mkdir(stagingDir, { recursive: true });

  try {
    onProgress?.({
      phase: "downloading",
      loaded: 0,
      total: release.asset.size || null,
      fraction: 0,
    });
    await io.download(release.asset.url, archivePath, (loaded, total) => {
      const known = total ?? (release.asset.size || null);
      onProgress?.({
        phase: "downloading",
        loaded,
        total: known,
        fraction: known ? Math.min(loaded / known, 0.99) : 0,
      });
    });

    // Integrity before anything is unpacked: a truncated or substituted file
    // never reaches the install folder.
    await io.verifyChecksum(archivePath, release.asset.sha256);

    onProgress?.({
      phase: "extracting",
      loaded: 0,
      total: null,
      fraction: 0.99,
    });

    if (release.archive === "nsis") {
      await io.extractInstaller(archivePath, stagingDir, () => {});
      await fsp.rm(path.join(stagingDir, "$PLUGINSDIR"), {
        recursive: true,
        force: true,
      });
      // Installer chrome is not part of the application.
      for (const entry of await fsp
        .readdir(stagingDir)
        .catch(() => [] as string[])) {
        if (/\.bmp$/i.test(entry)) {
          await fsp.rm(path.join(stagingDir, entry), { force: true });
        }
      }
    } else {
      await io.copy(archivePath, path.join(stagingDir, executableName));
      await io.chmod(path.join(stagingDir, executableName), 0o755);
    }

    const stagedExecutable = await findRecompLauncherExecutable(
      stagingDir,
      executableName
    );
    if (!stagedExecutable) {
      throw new Error("recomplauncher/executable-missing");
    }
    // Resolved before the swap, because the staging path stops existing once it
    // becomes the install folder.
    const relativeExecutable =
      path.relative(stagingDir, stagedExecutable) || executableName;

    const record: RecompLauncherInstallRecord = {
      version: release.version,
      installedAt: now().toISOString(),
      assetName: release.asset.name,
      sha256: release.asset.sha256,
      archive: release.archive,
      sourceUrl: release.url,
      executable: relativeExecutable,
    };

    // Written into staging before the swap: a full disk or permissions problem
    // here must not leave a new folder without its ownership record.
    await fsp.writeFile(
      path.join(stagingDir, RECOMPLAUNCHER_RECORD_FILE),
      `${JSON.stringify(record, null, 2)}\n`,
      "utf8"
    );

    onProgress?.({
      phase: "installing",
      loaded: 0,
      total: null,
      fraction: 0.99,
    });

    let movedAside = false;
    try {
      await fsp.rename(installDir, previousDir);
      movedAside = true;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }

    try {
      await fsp.rename(stagingDir, installDir);
    } catch (error) {
      if (movedAside) {
        await fsp.rename(previousDir, installDir).catch(() => undefined);
      }
      throw error;
    }

    if (movedAside) {
      await fsp
        .rm(previousDir, { recursive: true, force: true })
        .catch(() => undefined);
    }

    onProgress?.({
      phase: "installing",
      loaded: 0,
      total: null,
      fraction: 1,
    });

    return record;
  } catch (error) {
    await fsp
      .rm(stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
    throw error;
  } finally {
    await fsp.rm(archivePath, { force: true }).catch(() => undefined);
  }
};

/** Reads GNF's ownership record even when the executable has gone missing. */
export const readRecompLauncherRecordFile = async (
  installDir: string
): Promise<RecompLauncherInstallRecord | null> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      await fsp.readFile(
        path.join(installDir, RECOMPLAUNCHER_RECORD_FILE),
        "utf8"
      )
    );
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Partial<RecompLauncherInstallRecord>;
  if (typeof record.version !== "string" || !record.version) return null;
  if (typeof record.executable !== "string" || !record.executable) return null;

  return {
    version: record.version,
    installedAt: record.installedAt ?? "",
    assetName: record.assetName ?? "",
    sha256: record.sha256 ?? null,
    archive: record.archive ?? "nsis",
    sourceUrl: record.sourceUrl ?? RECOMPLAUNCHER_PROJECT_URL,
    executable: record.executable,
  };
};

export const readRecompLauncherInstallRecord = async (
  installDir: string
): Promise<{
  record: RecompLauncherInstallRecord;
  executablePath: string;
} | null> => {
  const record = await readRecompLauncherRecordFile(installDir);
  if (!record) return null;

  const executablePath = path.join(installDir, record.executable);
  const relative = path.relative(installDir, executablePath);
  if (
    relative === "" ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return null;
  }
  try {
    if (!(await fsp.stat(executablePath)).isFile()) return null;
  } catch {
    return null;
  }

  return { record, executablePath };
};

/**
 * Removes only the copy GNF installed. The record is what proves GNF owns the
 * folder, so an external installation or a folder that merely looks similar is
 * never deleted. Returns false when there was nothing managed to remove.
 */
export const removeRecompLauncherInstall = async ({
  installDir,
  workDir,
}: {
  installDir: string;
  workDir: string;
}): Promise<boolean> => {
  if (!path.isAbsolute(installDir) || !path.isAbsolute(workDir)) {
    throw new Error("recomplauncher/unsafe-remove-path");
  }
  // The record file, not the executable, is the ownership proof, so a broken
  // install can still be cleaned up.
  try {
    await fsp.access(path.join(installDir, RECOMPLAUNCHER_RECORD_FILE));
  } catch {
    return false;
  }

  await fsp.rm(installDir, { recursive: true, force: true });
  // Staging downloads are also GNF's; removing them keeps a removal clean.
  if (!isInside(installDir, workDir) && !isInside(workDir, installDir)) {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {
      // A still-open log or archive must not turn a successful removal into an
      // error; the next install clears the staging folder anyway.
    });
  }
  return true;
};

/** Turns installer failures into the sentence the settings card shows. */
export const describeRecompLauncherInstallError = (
  error: unknown,
  platform: NodeJS.Platform = process.platform
): string => {
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCode(error);

  if (message === "recomplauncher/checksum-mismatch") {
    return "The download did not match the SHA-256 that RecompLauncher published, so nothing was installed. Try again; if it keeps happening the release file may be damaged.";
  }
  if (message === "recomplauncher/checksum-missing") {
    return "That RecompLauncher release publishes no SHA-256 for its installer, so GNF cannot verify the download. Install it manually from recomplauncher.com.";
  }
  if (message === "recomplauncher/executable-missing") {
    return `The downloaded package did not contain ${platform === "linux" ? RECOMPLAUNCHER_APPIMAGE_NAME : RECOMPLAUNCHER_EXECUTABLE_NAME}. Nothing was changed; report this at ${RECOMPLAUNCHER_PROJECT_URL}.`;
  }
  if (message.startsWith("recomplauncher/external-install")) {
    const externalPath = message.split(":").slice(1).join(":").trim();
    return `GNF found RecompLauncher${externalPath ? ` at ${externalPath}` : ""} and will use that copy, so it did not install a second one. Remove the existing copy first if you want GNF to manage it.`;
  }
  if (message === "recomplauncher/downgrade") {
    return "The published release is older than the copy GNF already has, so it was not installed. GNF never downgrades RecompLauncher.";
  }
  if (message === "recomplauncher/unsupported-platform") {
    return describeUnsupportedRecompLauncherSystem(platform, process.arch);
  }
  if (message === "recomplauncher/release-unavailable") {
    return "RecompLauncher has no published build that can be installed on this system right now.";
  }
  if (code && NTFS_IN_USE.has(code)) {
    return "GNF could not replace the installed RecompLauncher because its folder is in use. Close RecompLauncher (and anything looking inside its folder) and try again.";
  }
  if (code === "ENOSPC") {
    return "There is not enough free disk space to install RecompLauncher. Free some space and try again.";
  }
  if (code === "ENOTFOUND" || code === "ECONNRESET" || code === "ETIMEDOUT") {
    return "The RecompLauncher download could not be reached. Check the connection and try again.";
  }
  if (code === "ERR_BAD_RESPONSE" || code === "ERR_BAD_REQUEST") {
    return "GitHub returned an error for the RecompLauncher download. Try again in a few minutes.";
  }
  if (code === "EACCES" || code === "EPERM") {
    return "GNF does not have permission to write the RecompLauncher folder. Check the folder's permissions or run GNF from a writable location.";
  }
  if (message.startsWith("recomplauncher/")) {
    return `RecompLauncher could not be installed (${message}). Nothing was changed.`;
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

export const buildRecompLauncherAppStatus = ({
  installed,
  external = null,
  managedRecordPresent = installed !== null,
  installDir,
  latestVersion,
  releaseError,
  supported,
  platform = process.platform,
  arch = process.arch,
  checkedAt = new Date().toISOString(),
}: {
  installed: {
    record: RecompLauncherInstallRecord;
    executablePath: string;
  } | null;
  external?: RecompLauncherExternalInstall | null;
  managedRecordPresent?: boolean;
  installDir: string;
  latestVersion: string | null;
  releaseError: string | null;
  supported: boolean;
  platform?: NodeJS.Platform;
  arch?: string;
  checkedAt?: string;
}): RecompLauncherAppStatus => {
  // An external build is used, not upgraded: GNF may not write to its folder.
  // Its registry version still lets the card say whether a newer release exists.
  const externalInstall = installed ? null : external;
  const installedVersion =
    installed?.record.version ?? externalInstall?.version ?? null;
  const updateAvailable = Boolean(
    installedVersion &&
      latestVersion &&
      compareRecompLauncherVersions(latestVersion, installedVersion) > 0
  );

  return {
    supported,
    unsupportedReason: supported
      ? null
      : describeUnsupportedRecompLauncherSystem(platform, arch),
    source: installed ? "managed" : externalInstall ? "external" : null,
    installedVersion,
    externalVersion: externalInstall?.version ?? null,
    managedRecordPresent,
    installPath: installed ? installDir : (externalInstall?.root ?? null),
    executablePath:
      installed?.executablePath ?? externalInstall?.executablePath ?? null,
    latestVersion,
    updateAvailable,
    releaseError,
    checkedAt,
    projectUrl: RECOMPLAUNCHER_PROJECT_URL,
  };
};
