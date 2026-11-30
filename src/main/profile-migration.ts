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
