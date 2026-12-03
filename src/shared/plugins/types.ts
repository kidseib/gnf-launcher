import type { GameShop } from "../../types/game.types.js";

export const PLUGIN_SDK_VERSION = 1;
export const PLUGIN_PACKAGE_EXTENSION = "hydraplugin";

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
  | "ui:settings-panel";

export interface PluginProviderManifest {
  /** Stable provider id used by the plugin host. */
  id: string;
  name: string;
  shop: GameShop;
}

export type PluginSettingValue = string | boolean;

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
  settings?: PluginSettingDefinition[];
}

export type PluginTrust = "unsigned" | "verified";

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
  changelog?: string;
}

export interface PluginRepositoryInstallOptions {
  id: string;
  version: string;
  sdkVersion: number;
  permissions: PluginPermission[];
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
  executablePath?: string | null;
  installFolder?: string | null;
  installedSizeInBytes?: number | null;
  installRecordId?: string | null;
  updateAvailable?: boolean;
}

export interface PluginProviderImportResult {
  pluginId: string;
  providerId: string;
  total: number;
  added: number;
  updated: number;
  duplicates: number;
  skipped: number;
}
