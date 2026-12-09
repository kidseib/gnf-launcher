import type { GameShop } from "../../types/game.types.js";

export const PLUGIN_SDK_VERSION = 4;
export const supportsPluginSdk = (version: unknown): version is number =>
  typeof version === "number" &&
  Number.isInteger(version) &&
  version >= 1 &&
  version <= PLUGIN_SDK_VERSION;
/** GNF package extension; legacy `.hydraplugin` archives stay installable. */
export const PLUGIN_PACKAGE_EXTENSION = "gnfplugin";
export const PLUGIN_LEGACY_PACKAGE_EXTENSIONS = ["hydraplugin"] as const;

/** Provider actions a package may register. Enumerate is always required. */
export const PLUGIN_PROVIDER_ACTIONS = [
  "launch",
  "install",
  "update",
  "uninstall",
] as const;

export type PluginProviderAction = (typeof PLUGIN_PROVIDER_ACTIONS)[number];

/** Actions that run as a persisted installation job. */
export type PluginProviderJobAction = Extract<
  PluginProviderAction,
  "install" | "update" | "uninstall"
>;

export type PluginProviderJobStatus =
  | "queued"
  | "running"
  | "paused"
  | "cancelling"
  | "cancelled"
  | "completed"
  | "failed"
  | "interrupted";

/**
 * Every permission is a closed, human-readable capability. A plugin can never
 * acquire a capability by naming it at runtime: the manifest is validated at
 * install time and the main process only exposes what was granted then.
 */
export type PluginPermission =
  | "library:read"
  | `library:import:${GameShop}`
  | `network:https:${string}`
  | "credentials:own"
  | "ui:settings-panel"
  | `provider:${PluginProviderAction}:${GameShop}`
  | "background:refresh"
  | "integration:itch"
  | "integration:recomplauncher"
  | "integration:gog"
  | "saves:manage"
  | "saves:hooks";

/** Storage backends a save provider may declare. Folder is the built-in one. */
export const PLUGIN_SAVE_BACKENDS = ["folder"] as const;
export type PluginSaveBackend = (typeof PLUGIN_SAVE_BACKENDS)[number];

/** Lifecycle hooks the host runs for an active save provider. */
export const PLUGIN_SAVE_HOOKS = [
  "pre-launch-pull",
  "post-exit-backup",
] as const;
export type PluginSaveHook = (typeof PLUGIN_SAVE_HOOKS)[number];

/**
 * SDK 4 save-provider declaration. The plugin owns policy and settings; the
 * main process owns the snapshot engine, so plugin code never receives a
 * filesystem handle. A manifest may declare at most one save provider.
 */
export interface PluginSaveProviderManifest {
  id: string;
  name: string;
  backend: PluginSaveBackend;
  /** Optional lifecycle hooks; each also requires `saves:hooks`. */
  hooks?: PluginSaveHook[];
  /** Manifest-driven per-game controls rendered in the game save panel. */
  perGameSettings?: PluginSettingDefinition[];
}

export interface PluginProviderManifest {
  /** Stable provider id used by the plugin host. */
  id: string;
  name: string;
  shop: GameShop;
  /** Enumerates an owned catalogue suitable for read-only browsing. */
  catalogue?: true;
  /** An optional local password input backed by the encrypted plugin vault. */
  credential?: { key: string; label: string; help?: string };
  /** Optional provider-owned actions, each also requiring its permission. */
  actions?: PluginProviderAction[];
  /** Actions that run as persistent jobs; each must also be declared. */
  jobs?: PluginProviderJobAction[];
  /** Opt-in background resync cadence for providers with `refresh`. */
  refreshIntervalMinutes?: number;
  /** Opt-in pause/resume for install and update jobs. */
  supportsPause?: boolean;
  /** Prefix of local ids from before this provider adopted a scoped identity. */
  legacyObjectIdPrefix?: string;
}

export type PluginSettingValue = string | boolean;

/** The active provider that can install a custom-catalogue game. */
export interface PluginProviderInstallTarget {
  name?: string;
  pluginId: string;
  providerId: string;
  actions: PluginProviderAction[];
  jobs: PluginProviderJobAction[];
  supportsPause: boolean;
}

export interface PluginSettingOption {
  value: string;
  label: string;
}

/** A non-secret, schema-driven control rendered in Settings → Plugins. */
export interface PluginSettingDefinition {
  key: string;
  label: string;
  description?: string;
  type: "text" | "boolean" | "select";
  default?: PluginSettingValue;
  options?: PluginSettingOption[];
}

export interface PluginManifest {
  schemaVersion: 1;
  /** Immutable reverse-DNS identifier, used as the install folder name. */
  id: string;
  name: string;
  version: string;
  sdkVersion: number;
  description?: string;
  author?: string;
  homepage?: string;
  /** JavaScript file, relative to the package root. */
  entry: string;
  permissions: PluginPermission[];
  providers?: PluginProviderManifest[];
  /** SDK 4 optional save provider. Requires `saves:manage`. */
  saveProvider?: PluginSaveProviderManifest;
  settings?: PluginSettingDefinition[];
}

export type PluginTrust = "unsigned" | "verified" | "bundled";

export interface InstalledPlugin {
  manifest: PluginManifest;
  enabled: boolean;
  trust: PluginTrust;
  digest: string;
  installedAt: string;
  updatedAt: string;
  directory: string;
  error: string | null;
  /** Trusted publisher key that signed this package, when verified. */
  publisherKeyId?: string | null;
  /** True when the previous installed version is still available. */
  canRollback: boolean;
  /** Providers registered by the running host, when it is active. */
  activeProviders: string[];
  /** Declared setting values, including defaults, for the settings form. */
  settings?: Record<string, PluginSettingValue>;
  /** Background refresh state for a provider that opted in. */
  backgroundRefresh?: PluginBackgroundRefreshState[];
}

export interface PluginBackgroundRefreshState {
  providerId: string;
  intervalMinutes: number;
  lastRefreshAt: string | null;
  nextRefreshAt: string | null;
  lastError: string | null;
}

export interface PluginRepositoryIndexEntry {
  id: string;
  name: string;
  version: string;
  sdkVersion: number;
  description?: string;
  author?: string;
  homepage?: string;
  permissions: PluginPermission[];
  minHydraVersion?: string;
  maxHydraVersion?: string;
  downloadUrl: string;
  sha256: string;
  publisherKeyId?: string;
  changelog?: string;
}

export interface PluginRepositoryInstallOptions {
  id: string;
  version: string;
  sdkVersion: number;
  permissions: PluginPermission[];
  publisherKeyId?: string;
}

export interface PluginRepositoryIndex {
  schemaVersion: 1;
  name: string;
  plugins: PluginRepositoryIndexEntry[];
}

/** The last fetched state of one user-configured repository. */
export interface PluginRepositorySource {
  url: string;
  index: PluginRepositoryIndex | null;
  error: string | null;
  fetchedAt: string | null;
}

export interface PluginRegistryState {
  version: 1;
  allowUnsigned: boolean;
  plugins: Record<
    string,
    {
      enabled: boolean;
      trust: PluginTrust;
      digest: string;
      installedAt: string;
      updatedAt: string;
      publisherKeyId?: string | null;
    }
  >;
}

export interface PluginProviderGame {
  objectId: string;
  title: string;
  iconUrl?: string | null;
  coverImageUrl?: string | null;
  description?: string | null;
  developers?: string[];
  publishers?: string[];
  tags?: string[];
  /** Release date the source gives, in any unambiguous date form. */
  releaseDate?: string | null;
  /** Every real screenshot URL the source lists. */
  screenshots?: string[];
  executablePath?: string | null;
  installFolder?: string | null;
  installedSizeInBytes?: number | null;
  installRecordId?: string | null;
  /** Explicit install fact; without it a cave still decides install state. */
  installed?: boolean;
  /** Local id used before an SDK 3 custom provider gained its scoped identity. */
  legacyObjectId?: string | null;
  updateAvailable?: boolean;
}

/** Providers may return a game array or identify items skipped during discovery. */
/** How the host is asking a provider to enumerate its catalogue. */
export interface PluginProviderEnumerationContext {
  /** `library` is an owned import; `catalogue` is read-only discovery. */
  mode: "library" | "catalogue";
}

export interface PluginProviderEnumeration {
  games: PluginProviderGame[];
  skipped?: number;
}

export interface PluginProviderImportResult {
  pluginId: string;
  providerId: string;
  total: number;
  added: number;
  updated: number;
  duplicates: number;
  skipped: number;
  /** Providers that expose install folders can report installed games. */
  installed: number;
}

export interface PluginProviderCredentialInput {
  key: string;
  value: string;
  persist?: boolean;
}

export interface PluginProviderProgress {
  phase: "enumerating" | "metadata";
  processed: number;
  total: number | null;
}

/** One file written by a provider job, relative to its destination. */
export interface PluginProviderJobFile {
  path: string;
  sizeBytes?: number | null;
  sha256?: string | null;
}

/** The installed-file record a completed job leaves behind. */
export interface PluginProviderJobManifest {
  files: PluginProviderJobFile[];
  executablePath?: string | null;
  installFolder?: string | null;
  installedSizeInBytes?: number | null;
  /** Provider version installed by this job, for update checks. */
  version?: string | null;
}

/** Real byte progress reported by a provider job. */
export interface PluginProviderJobProgress {
  phase: string;
  processedBytes: number;
  totalBytes: number | null;
}

/** A persisted provider installation, update or removal job. */
export interface PluginProviderJob {
  id: string;
  pluginId: string;
  providerId: string;
  shop: GameShop;
  objectId: string;
  title: string;
  action: PluginProviderJobAction;
  status: PluginProviderJobStatus;
  destination: string;
  phase: string;
  processedBytes: number;
  totalBytes: number | null;
  speedBytesPerSecond: number | null;
  etaSeconds: number | null;
  canPause: boolean;
  canCancel: boolean;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  manifest: PluginProviderJobManifest | null;
}

/** A job without its manifest, for renderer lists and updates. */
export type PluginProviderJobSummary = Omit<PluginProviderJob, "manifest"> & {
  fileCount: number;
};

/** Action context passed to install/update/uninstall callbacks. */
export interface PluginProviderJobContext {
  jobId: string;
  destination: string;
  action: PluginProviderJobAction;
  canPause: boolean;
}

export interface PluginProviderCatalogue {
  games: Pick<
    PluginProviderGame,
    | "objectId"
    | "title"
    | "coverImageUrl"
    | "iconUrl"
    | "description"
    | "developers"
    | "publishers"
    | "tags"
    | "releaseDate"
    | "screenshots"
    | "installed"
  >[];
  skipped: number;
}

/** The closed result surface a provider action may return to the host. */
export type PluginProviderActionResult =
  | { kind: "launch"; executablePath?: string | null }
  | { kind: "installed"; manifest: PluginProviderJobManifest }
  | { kind: "external"; url: string }
  | { kind: "uninstalled" }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string }
  | { kind: "message"; message: string }
  | { kind: "none" };
