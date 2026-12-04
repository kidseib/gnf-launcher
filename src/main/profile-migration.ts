import fs from "node:fs";
import path from "node:path";

/**
 * Safe profile resolution for Hydra More Integrations.
 *
 * Design decision: an existing profile is **adopted in place**, never copied.
 * Copying a LevelDB while the owning app (or a crashed instance) still has it
 * open can produce a torn database — exactly the kind of data loss this fork
 * must not introduce. Adopting keeps every library row, download, setting and
 * playtime entry, and leaves the original directory untouched.
 *
 * Users who want a physically separate profile can set `MI_PROFILE_DIR` or
 * `MI_PROFILE_MODE=separate`; the fork then starts with a fresh profile and
 * never writes into the adopted one.
 */

export const PROFILE_MARKER_FILE = ".hydra-mi-profile.json";
export const PROFILE_MARKER_VERSION = 1;

const DATABASE_ENTRY_PATTERN = /^hydra-db/;
const SKIPPED_PROFILE_ENTRIES = new Set([
  "Backups",
  "Screenshots",
  "logs",
  "logs-staging",
  "Crashpad",
  "GPUCache",
  "Cache",
  "Code Cache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "Downloads",
  "downloads",
]);

export type ProfileSource =
  | "explicit-override"
  | "portable"
  | "development"
  | "existing-fork-profile"
  | "adopted-legacy-profile"
  | "fresh-profile";

export interface ProfileSelection {
  path: string | undefined;
  source: ProfileSource;
  /** Set when `path` belongs to a profile created by another Hydra build. */
  adoptedFrom?: string;
}

export interface SelectProfileRootInput {
  appDataPath?: string;
  portableRoot?: string;
  explicitUserDataPath?: string;
  brandFolderName: string;
  legacyFolderNames: readonly string[];
  profileDirOverride?: string;
  /** `MI_PROFILE_MODE=separate` starts clean instead of adopting. */
  separateProfileMode?: boolean;
}

const isNonEmptyDirectory = (candidate: string): boolean => {
  try {
    return (
      fs.statSync(candidate).isDirectory() &&
      fs.readdirSync(candidate).length > 0
    );
  } catch {
    return false;
  }
};

/** A directory is a Hydra profile when it holds a LevelDB database folder. */
export const hasHydraDatabase = (directory: string): boolean => {
  try {
    return fs
      .readdirSync(directory)
      .some((entry) => DATABASE_ENTRY_PATTERN.test(entry));
  } catch {
    return false;
  }
};

export const selectProfileRoot = ({
  appDataPath,
  portableRoot,
  explicitUserDataPath,
  brandFolderName,
  legacyFolderNames,
  profileDirOverride,
  separateProfileMode = false,
}: SelectProfileRootInput): ProfileSelection => {
  // 1. Explicit, user-chosen location always wins.
  if (profileDirOverride && path.isAbsolute(profileDirOverride)) {
    return { path: profileDirOverride, source: "explicit-override" };
  }

  // 2. Portable builds keep everything beside the executable.
  if (portableRoot) return { path: portableRoot, source: "portable" };

  // 3. Local development can isolate its profile.
  if (explicitUserDataPath) {
    return { path: explicitUserDataPath, source: "development" };
  }

  if (!appDataPath) return { path: undefined, source: "fresh-profile" };

  const brandPath = path.join(appDataPath, brandFolderName);

  // 4. An existing fork profile is reused as-is.
  if (isNonEmptyDirectory(brandPath) || hasHydraDatabase(brandPath)) {
    return { path: brandPath, source: "existing-fork-profile" };
  }

  // 5. A separate profile was requested: start clean, never touch the old one.
  if (separateProfileMode) {
    return { path: brandPath, source: "fresh-profile" };
  }

  // 6. Adopt an existing profile created by another Hydra build (zero-copy).
  for (const folderName of legacyFolderNames) {
    const legacyPath = path.join(appDataPath, folderName);
    if (hasHydraDatabase(legacyPath)) {
      return {
        path: legacyPath,
        source: "adopted-legacy-profile",
        adoptedFrom: legacyPath,
      };
    }
  }

  // 7. Nothing to adopt.
  return { path: brandPath, source: "fresh-profile" };
};

export interface WritableDirectoryResult {
  ok: boolean;
  path: string;
  error?: string;
}

/**
 * Creates the directory and proves it is writable. Portable builds launched
 * from a read-only location (mounted AppImage, Program Files, USB read-only)
 * must degrade instead of crashing before any window exists.
 */
export const ensureWritableDirectory = (
  directory: string
): WritableDirectoryResult => {
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  } catch (error) {
    return {
      ok: false,
      path: directory,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const probe = path.join(directory, `.write-probe-${process.pid}`);
  try {
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
  } catch (error) {
    return {
      ok: false,
      path: directory,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  return { ok: true, path: directory };
};

export interface ProfileMarker {
  markerVersion: number;
  adoptedBy: string;
  adoptedAt: string;
  adoptedFrom?: string;
}

export const readProfileMarker = (directory: string): ProfileMarker | null => {
  try {
    const raw = fs.readFileSync(
      path.join(directory, PROFILE_MARKER_FILE),
      "utf8"
    );
    const parsed = JSON.parse(raw) as ProfileMarker;
    return parsed?.markerVersion === PROFILE_MARKER_VERSION ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * Records that this fork is using the directory, without moving or changing
 * any user data. Best-effort: a failure here must never block startup.
 */
export const markProfileAdopted = (
  directory: string,
  appId: string,
  adoptedFrom?: string
): boolean => {
  try {
    const marker: ProfileMarker = {
      markerVersion: PROFILE_MARKER_VERSION,
      adoptedBy: appId,
      adoptedAt: new Date().toISOString(),
      ...(adoptedFrom ? { adoptedFrom } : {}),
    };
    fs.writeFileSync(
      path.join(directory, PROFILE_MARKER_FILE),
      `${JSON.stringify(marker, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 }
    );
    return true;
  } catch {
    return false;
  }
};

/** Exposed for documentation/tests: entries intentionally never auto-copied. */
export const getSkippedProfileEntries = (): string[] => [
  ...SKIPPED_PROFILE_ENTRIES,
];

export interface UsableProfileResult {
  path?: string;
  /** Why the selected folder was replaced (read-only volume, permissions). */
  fallbackReason?: string;
}

/**
 * Proves the profile folder is writable before the app writes anything.
 * A read-only location (mounted AppImage, Program Files, read-only USB) falls
 * back to the per-user folder instead of crashing before a window exists, and
 * never requires administrator rights.
 */
export const resolveUsableProfilePath = ({
  selection,
  appDataPath,
  brandFolderName,
  preferPerUser = false,
}: {
  selection: ProfileSelection;
  appDataPath?: string;
  brandFolderName: string;
  /**
   * Set while an existing per-user profile still has to be imported: this
   * session runs from the per-user profile, and the portable folder is not
   * created yet, so the next launch can still import into it.
   */
  preferPerUser?: boolean;
}): UsableProfileResult => {
  if (!preferPerUser && selection.path) {
    const writable = ensureWritableDirectory(selection.path);
    if (writable.ok) return { path: writable.path };
    if (!appDataPath) return { fallbackReason: writable.error };
  }

  if (!appDataPath) return {};

  const fallback = ensureWritableDirectory(
    path.join(appDataPath, brandFolderName)
  );

  return fallback.ok
    ? {
        path: fallback.path,
        fallbackReason: preferPerUser ? "pending-import" : "read-only",
      }
    : { fallbackReason: "read-only" };
};

/** A profile written within this window may belong to a running instance. */
const ACTIVE_PROFILE_WINDOW_MS = 5 * 60_000;

export type PortableProfileImportStatus =
  | "imported"
  | "skipped"
  /** Retry next launch instead of creating an empty portable profile. */
  | "pending"
  | "not-portable";

export interface PortableProfileImportResult {
  status: PortableProfileImportStatus;
  target?: string;
  source?: string;
  reason?: string;
}

export const PROFILE_RUNNING_MARKER_FILE = ".gnf-running.json";

interface ProfileRunningMarker {
  pid: number;
  startedAt: string;
}

/** A marker older than this is stale even if its pid was reused. */
const RUNNING_MARKER_MAX_AGE_MS = 8 * 60 * 60_000;

const isProcessAlive = (pid: number): boolean => {
  if (!Number.isInteger(pid) || pid <= 0) return false;

  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Another user's process exists but cannot be signalled (Windows EPERM).
    return (error as NodeJS.ErrnoException)?.code === "EPERM";
  }
};

/** Marks a profile as in use, so a portable first launch can detect it. */
export const writeProfileRunningMarker = (directory?: string) => {
  if (!directory) return;

  const marker: ProfileRunningMarker = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
  };

  try {
    fs.writeFileSync(
      path.join(directory, PROFILE_RUNNING_MARKER_FILE),
      `${JSON.stringify(marker)}\n`,
      { encoding: "utf8", mode: 0o600 }
    );
  } catch {
    // A read-only profile still starts; only the portable import check is lost.
  }
};

export const removeProfileRunningMarker = (directory?: string) => {
  if (!directory) return;

  try {
    fs.rmSync(path.join(directory, PROFILE_RUNNING_MARKER_FILE), {
      force: true,
    });
  } catch {
    // The marker of a crashed instance is ignored by its pid check anyway.
  }
};

export const isProfileInUse = (directory: string): boolean => {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(directory, PROFILE_RUNNING_MARKER_FILE), "utf8")
    ) as Partial<ProfileRunningMarker>;

    if (typeof parsed?.pid !== "number") return false;

    const startedAt = Date.parse(parsed.startedAt ?? "");
    if (
      Number.isFinite(startedAt) &&
      Date.now() - startedAt > RUNNING_MARKER_MAX_AGE_MS
    ) {
      return false;
    }

    return isProcessAlive(parsed.pid);
  } catch {
    return false;
  }
};

const hasSingletonLock = (directory: string): boolean => {
  try {
    return fs.existsSync(path.join(directory, "SingletonLock"));
  } catch {
    return false;
  }
};

const latestProfileChange = (directory: string): number => {
  const databasePath = path.join(directory, "hydra-db");
  let latest = 0;

  try {
    latest = fs.statSync(databasePath).mtimeMs;
    for (const entry of fs.readdirSync(databasePath)) {
      try {
        latest = Math.max(
          latest,
          fs.statSync(path.join(databasePath, entry)).mtimeMs
        );
      } catch {
        // A file that disappears while scanning is not an error here.
      }
    }
  } catch {
    return 0;
  }

  return latest;
};

const copyProfileEntries = (source: string, target: string) => {
  fs.cpSync(source, target, {
    recursive: true,
    preserveTimestamps: true,
    force: false,
    errorOnExist: true,
    // Caches and logs are not user data and can be several hundred MiB.
    filter: (sourcePath) => {
      const relative = path.relative(source, sourcePath);
      if (!relative) return true;

      return !SKIPPED_PROFILE_ENTRIES.has(relative.split(path.sep)[0]);
    },
  });
};

/**
 * Optional self-contained portable mode: the first launch of a portable build
 * beside an existing per-user profile imports that profile next to the
 * executable, so settings, library, themes and playtime are kept
 * (downloaded files stay in the old folder: they are large and can be
 * downloaded again).
 *
 * The import is a copy, never a move: the original directory is left exactly
 * as it was. It only runs when the portable folder does not exist yet and no
 * other file claims it, the source profile is not locked (a running instance
 * holds `SingletonLock`) and was last written more than five minutes ago (a
 * fresh profile can belong to a running instance, and copying a live LevelDB
 * can tear it). Otherwise the result is `pending` and the session runs from
 * the per-user profile, so the next launch retries instead of creating an
 * empty portable folder that would block the import forever. The copy is
 * written to a staging folder and renamed into place, so a failure leaves no
 * half-imported profile.
 */
export const importProfileIntoPortableRoot = ({
  portableRoot,
  appDataPath,
  folderNames,
  now = Date.now(),
  activeWindowMs = ACTIVE_PROFILE_WINDOW_MS,
  copy = copyProfileEntries,
  disabled = false,
}: {
  portableRoot?: string;
  appDataPath?: string;
  folderNames: readonly string[];
  now?: number;
  activeWindowMs?: number;
  copy?: (source: string, target: string) => void;
  disabled?: boolean;
}): PortableProfileImportResult => {
  if (!portableRoot) return { status: "not-portable" };
  if (disabled) {
    return { status: "skipped", target: portableRoot, reason: "disabled" };
  }

  if (fs.existsSync(portableRoot)) {
    return {
      status: "skipped",
      target: portableRoot,
      reason: hasHydraDatabase(portableRoot)
        ? "portable-profile-exists"
        : "portable-folder-not-empty",
    };
  }

  if (!appDataPath) {
    return { status: "skipped", target: portableRoot, reason: "no-app-data" };
  }

  const source = folderNames
    .map((folderName) => path.join(appDataPath, folderName))
    .find((candidate) => hasHydraDatabase(candidate));

  if (!source) {
    return {
      status: "skipped",
      target: portableRoot,
      reason: "no-existing-profile",
    };
  }

  const latestChange = latestProfileChange(source);
  if (
    hasSingletonLock(source) ||
    isProfileInUse(source) ||
    (latestChange > 0 && now - latestChange < activeWindowMs)
  ) {
    return {
      status: "pending",
      target: portableRoot,
      source,
      reason: "profile-looks-active",
    };
  }

  const staging = `${portableRoot}.import-${process.pid}`;

  try {
    fs.rmSync(staging, { recursive: true, force: true });
    copy(source, staging);

    if (!hasHydraDatabase(staging)) {
      throw new Error("portable-import-incomplete");
    }

    fs.renameSync(staging, portableRoot);

    return { status: "imported", source, target: portableRoot };
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });

    // No partial profile was written, so retry next launch from the per-user
    // profile instead of creating an empty portable folder now.
    return {
      status: "pending",
      target: portableRoot,
      source,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
};
