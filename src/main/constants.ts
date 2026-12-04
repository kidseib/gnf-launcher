import { app } from "electron";
import path from "node:path";
import fs from "node:fs";
import { SystemPath } from "./services/system-path";
import { BRAND } from "./branding";
import {
  ensureWritableDirectory,
  importProfileIntoPortableRoot,
  markProfileAdopted,
  resolveUsableProfilePath,
  selectProfileRoot,
} from "./profile-migration";
import { SERVICE_CONFIG } from "./services/service-config";

// electron-builder exposes the launcher path, even when running from its
// temporary extraction directory. AppImage exposes its original path too.
const portableExecutable = app.isPackaged
  ? process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE
  : undefined;

/**
 * Portable data lives beside the launcher. A `GNF-Portable-Data` folder wins;
 * existing `Hydra-Portable-Data` folders are adopted in place so a portable
 * user keeps the profile, downloads and settings after the rename instead of
 * starting empty beside their old data.
 */
const resolvePortableRoot = (
  executablePath: string | undefined
): string | undefined => {
  if (!executablePath || !path.isAbsolute(executablePath)) return undefined;
  const directory = path.dirname(executablePath);
  const candidates = [
    BRAND.portableDataFolderName,
    ...BRAND.legacyPortableDataFolderNames,
  ].map((folderName) => path.join(directory, folderName));
  return (
    candidates.find((candidate) => fs.existsSync(candidate)) ??
    path.join(directory, BRAND.portableDataFolderName)
  );
};

const portableRootCandidate = resolvePortableRoot(portableExecutable);

/** True for builds whose files cannot be replaced while running. */
export const isPortableBuild = Boolean(portableRootCandidate);

const getAppDataPath = (): string | undefined => {
  try {
    return app.getPath("appData");
  } catch {
    return undefined;
  }
};

const developmentUserDataPath = !app.isPackaged
  ? import.meta.env.MAIN_VITE_USER_DATA_PATH
  : undefined;

/**
 * Optional self-contained portable mode. A portable build beside an existing
 * per-user profile imports that profile once, next to the executable, so the
 * library, settings, themes and playtime survive the switch. The import is
 * a copy (the per-user profile is never moved or deleted), it refuses a
 * profile that looks like it is still in use, and `GNF_PORTABLE_NO_IMPORT=1`
 * keeps a portable install completely fresh on purpose.
 */
const portableProfileImport = importProfileIntoPortableRoot({
  portableRoot: portableRootCandidate,
  appDataPath: getAppDataPath(),
  folderNames: [BRAND.userDataFolderName, ...BRAND.legacyUserDataFolderNames],
  disabled: process.env.GNF_PORTABLE_NO_IMPORT === "1",
});

export { portableProfileImport };

const profileSelection = selectProfileRoot({
  appDataPath: getAppDataPath(),
  portableRoot: portableRootCandidate,
  explicitUserDataPath: developmentUserDataPath,
  brandFolderName: BRAND.userDataFolderName,
  legacyFolderNames: BRAND.legacyUserDataFolderNames,
  // New names win; the MI_* names stay supported so existing shortcuts,
  // portable launchers and documented setups keep working after the rename.
  profileDirOverride: process.env.GNF_PROFILE_DIR ?? process.env.MI_PROFILE_DIR,
  separateProfileMode:
    (process.env.GNF_PROFILE_MODE ?? process.env.MI_PROFILE_MODE) ===
    "separate",
});

// A read-only location (mounted AppImage, Program Files, read-only USB) must
// degrade to a per-user profile instead of throwing before any window exists.
// While an existing per-user profile still has to be imported, this session
// runs from it and the portable folder is not created yet, so the import is
// retried on a later launch instead of permanently blocking itself.
const usableProfile = resolveUsableProfilePath({
  selection: profileSelection,
  appDataPath: getAppDataPath(),
  brandFolderName: BRAND.userDataFolderName,
  preferPerUser: portableProfileImport.status === "pending",
});

if (usableProfile.fallbackReason) {
  // eslint-disable-next-line no-console
  console.error(
    `[profile] ${profileSelection.path} not used (${usableProfile.fallbackReason}); using ${usableProfile.path ?? "the default profile"}`
  );
}

const userDataPath = usableProfile.path;

/** Data directory beside the executable, only when it is actually in use. */
export const portableRoot =
  profileSelection.source === "portable" &&
  userDataPath === portableRootCandidate
    ? portableRootCandidate
    : undefined;

if (userDataPath) {
  app.setPath("userData", userDataPath);
  if (portableRoot) app.setPath("sessionData", userDataPath);
}

if (profileSelection.source === "adopted-legacy-profile" && userDataPath) {
  // Zero-copy adoption: the profile is reused where it is, never duplicated.
  markProfileAdopted(userDataPath, BRAND.appId, profileSelection.adoptedFrom);
}

export const profileSource = profileSelection.source;
export const profilePath = userDataPath;
export const adoptedLegacyProfile =
  profileSelection.source === "adopted-legacy-profile";

export const defaultDownloadsPath = portableRoot
  ? path.join(portableRoot, "Downloads")
  : SystemPath.getPath("downloads");

if (portableRoot) ensureWritableDirectory(defaultDownloadsPath);

export const isStaging = SERVICE_CONFIG.apiUrl.includes("staging");

export const windowsStartMenuPath = path.join(
  SystemPath.getPath("appData"),
  "Microsoft",
  "Windows",
  "Start Menu",
  "Programs"
);
export const publicProfilePath = "C:/Users/Public";

export const levelDatabasePath = path.join(
  SystemPath.getPath("userData"),
  `hydra-db${isStaging ? "-staging" : ""}`
);

export const commonRedistPath = path.join(
  SystemPath.getPath("userData"),
  "CommonRedist"
);

export const logsPath = path.join(
  SystemPath.getPath("userData"),
  `logs${isStaging ? "-staging" : ""}`
);

export const screenshotsPath = path.join(
  SystemPath.getPath("userData"),
  "Screenshots"
);

export const achievementSoundPath = app.isPackaged
  ? path.join(process.resourcesPath, "achievement.wav")
  : path.join(__dirname, "..", "..", "resources", "achievement.wav");

export const chatMessageSoundPath = app.isPackaged
  ? path.join(process.resourcesPath, "chat-message.wav")
  : path.join(
      __dirname,
      "..",
      "..",
      "src",
      "big-picture",
      "src",
      "assets",
      "audio",
      "Favorite Sound.wav"
    );

export const backupsPath = path.join(SystemPath.getPath("userData"), "Backups");

export const appVersion = app.getVersion() + (isStaging ? "-staging" : "");

export const ASSETS_PATH = path.join(SystemPath.getPath("userData"), "Assets");

export const THEMES_PATH = path.join(SystemPath.getPath("userData"), "themes");

export const INTERVALS = {
  processWatcher: 2_000,
  downloadWatcher: 2_000,
  debridReadinessWatcher: 5_000,
  achievementWatcher: 2_000,
  emulatorSouvenirWatcher: 500,
  seedStatusWatcher: 2_000,
  updateChecker: 60_000 * 50, // 50 minutes
  powerSaveBlockerSync: 20_000,
};

export const DEFAULT_ACHIEVEMENT_SOUND_VOLUME = 0.15;

export const SOUVENIR_RETRY_BASE_DELAY_MS = 10_000;
export const SOUVENIR_RETRY_MAX_DELAY_MS = 15 * 60_000;
export const SOUVENIR_TERMINAL_RETENTION_MS = 7 * 24 * 60 * 60_000;
export const SOUVENIR_PAUSED_RETENTION_MS = 30 * 24 * 60 * 60_000;
export const SOUVENIR_SYNC_METADATA_TIMEOUT_MS = 5_000;

export const DECKY_PLUGINS_LOCATION = path.join(
  SystemPath.getPath("home"),
  "homebrew",
  "plugins"
);

export const HYDRA_DECKY_PLUGIN_LOCATION = path.join(
  DECKY_PLUGINS_LOCATION,
  "Hydra"
);

// Re-exported so callers do not need to import node:fs just to inspect a path.
export const pathExists = (target: string): boolean => {
  try {
    return fs.existsSync(target);
  } catch {
    return false;
  }
};
