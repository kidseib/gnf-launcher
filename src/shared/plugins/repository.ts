import {
  PLUGIN_ID_PATTERN,
  PLUGIN_VERSION_PATTERN,
  comparePluginVersions,
  isPluginPermission,
} from "./manifest.js";
import { isWithinBounds } from "./version-gate.js";
import {
  supportsPluginSdk,
  type PluginPermission,
  type PluginRepositoryIndex,
  type PluginRepositoryIndexEntry,
} from "./types.js";

const MAX_PLUGINS = 500;
const MAX_CHANGELOG = 4000;
const MAX_URL = 2048;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalString = (
  value: unknown,
  field: string,
  maxLength: number
): string | undefined => {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > maxLength
  ) {
    throw new Error(`plugin/repository-invalid:${field}`);
  }
  return value.trim();
};

export const isLoopbackHostname = (hostname: string) =>
  hostname === "localhost" ||
  hostname === "127.0.0.1" ||
  hostname === "[::1]" ||
  hostname === "::1";

/**
 * Repositories are HTTPS. Loopback HTTP is allowed only so a developer can
 * serve a fixture locally; it is never accepted for a remote hostname.
 */
export const parseTrustedRepositoryUrl = (raw: unknown): URL => {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL) {
    throw new Error("plugin/repository-invalid-url");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("plugin/repository-invalid-url");
  }
  if (url.username || url.password) {
    throw new Error("plugin/repository-credentials-not-allowed");
  }
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && isLoopbackHostname(url.hostname)) return url;
  throw new Error("plugin/repository-https-required");
};

export const parsePluginRepositoryDownloadUrl = (raw: unknown): string => {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL) {
    throw new Error("plugin/repository-invalid:download-url");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("plugin/repository-invalid:download-url");
  }
  if (url.username || url.password) {
    throw new Error("plugin/repository-invalid:download-url");
  }
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && isLoopbackHostname(url.hostname))
  ) {
    throw new Error("plugin/repository-https-required");
  }
  return url.toString();
};

const parsePermissions = (value: unknown): PluginPermission[] => {
  if (!Array.isArray(value) || value.length > 32) {
    throw new Error("plugin/repository-invalid:permissions");
  }
  const permissions = value.map((permission) => {
    if (!isPluginPermission(permission)) {
      throw new Error("plugin/repository-invalid:permission");
    }
    return permission;
  });
  if (new Set(permissions).size !== permissions.length) {
    throw new Error("plugin/repository-invalid:permissions");
  }
  return permissions;
};

const parseEntry = (value: unknown): PluginRepositoryIndexEntry => {
  if (!isRecord(value)) {
    throw new Error("plugin/repository-invalid:plugin");
  }
  const allowedKeys = [
    "id",
    "name",
    "version",
    "sdkVersion",
    "description",
    "author",
    "homepage",
    "permissions",
    "minHydraVersion",
    "maxHydraVersion",
    "downloadUrl",
    "sha256",
    "publisherKeyId",
    "changelog",
  ];
  if (Object.keys(value).some((key) => !allowedKeys.includes(key))) {
    throw new Error("plugin/repository-invalid:unknown-field");
  }
  if (typeof value.id !== "string" || !PLUGIN_ID_PATTERN.test(value.id)) {
    throw new Error("plugin/repository-invalid:id");
  }
  if (!value.id.startsWith("org.") && !value.id.startsWith("gg.")) {
    throw new Error("plugin/repository-invalid:id");
  }
  const name = optionalString(value.name, "name", 120);
  if (!name) throw new Error("plugin/repository-invalid:name");
  if (
    typeof value.version !== "string" ||
    !PLUGIN_VERSION_PATTERN.test(value.version)
  ) {
    throw new Error("plugin/repository-invalid:version");
  }
  if (!supportsPluginSdk(value.sdkVersion)) {
    throw new Error("plugin/repository-incompatible-sdk");
  }
  const sha256 =
    typeof value.sha256 === "string" ? value.sha256.toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error("plugin/repository-invalid:sha256");
  }
  const minHydraVersion = optionalString(
    value.minHydraVersion,
    "minHydraVersion",
    80
  );
  const maxHydraVersion = optionalString(
    value.maxHydraVersion,
    "maxHydraVersion",
    80
  );
  for (const bound of [minHydraVersion, maxHydraVersion]) {
    if (bound !== undefined && !SEMVER_PATTERN.test(bound)) {
      throw new Error("plugin/repository-invalid:compatibility");
    }
  }
  if (
    minHydraVersion &&
    maxHydraVersion &&
    comparePluginVersions(minHydraVersion, maxHydraVersion) > 0
  ) {
    throw new Error("plugin/repository-invalid:compatibility");
  }

  const publisherKeyId = optionalString(
    value.publisherKeyId,
    "publisherKeyId",
    120
  );
  if (
    publisherKeyId !== undefined &&
    !/^[A-Za-z0-9._:-]{1,120}$/.test(publisherKeyId)
  ) {
    throw new Error("plugin/repository-invalid:publisherKeyId");
  }

  const description = optionalString(value.description, "description", 500);
  const author = optionalString(value.author, "author", 120);
  const homepage = optionalString(value.homepage, "homepage", 500);
  const changelog = optionalString(value.changelog, "changelog", MAX_CHANGELOG);

  return {
    id: value.id,
    name,
    version: value.version,
    sdkVersion: value.sdkVersion,
    permissions: parsePermissions(value.permissions),
    downloadUrl: parsePluginRepositoryDownloadUrl(value.downloadUrl),
    sha256,
    ...(description ? { description } : {}),
    ...(author ? { author } : {}),
    ...(homepage ? { homepage } : {}),
    ...(minHydraVersion ? { minHydraVersion } : {}),
    ...(maxHydraVersion ? { maxHydraVersion } : {}),
    ...(publisherKeyId ? { publisherKeyId } : {}),
    ...(changelog ? { changelog } : {}),
  };
};

export const parsePluginRepositoryIndex = (
  value: unknown
): PluginRepositoryIndex => {
  if (!isRecord(value)) {
    throw new Error("plugin/repository-invalid:root");
  }
  const allowedKeys = ["schemaVersion", "name", "plugins"];
  if (Object.keys(value).some((key) => !allowedKeys.includes(key))) {
    throw new Error("plugin/repository-invalid:unknown-field");
  }
  if (value.schemaVersion !== 1) {
    throw new Error("plugin/repository-invalid:schema-version");
  }
  const name = optionalString(value.name, "repository-name", 120);
  if (!name) throw new Error("plugin/repository-invalid:repository-name");
  if (!Array.isArray(value.plugins) || value.plugins.length > MAX_PLUGINS) {
    throw new Error("plugin/repository-invalid:plugins");
  }
  const plugins = value.plugins.map(parseEntry);
  if (new Set(plugins.map((plugin) => plugin.id)).size !== plugins.length) {
    throw new Error("plugin/repository-invalid:duplicate-plugin");
  }
  return { schemaVersion: 1, name, plugins };
};

export const assertPluginCompatible = (
  plugin: Pick<
    PluginRepositoryIndexEntry,
    "id" | "minHydraVersion" | "maxHydraVersion"
  >,
  currentVersion: string
): void => {
  // Uses the product-lines-aware comparison: a package that asks for
  // `1.0.0-beta.7` is satisfied by the numeric 1.0.1 that replaced it.
  if (
    !isWithinBounds(currentVersion, {
      min: plugin.minHydraVersion,
      max: plugin.maxHydraVersion,
    })
  ) {
    throw new Error("plugin/repository-incompatible-hydra");
  }
};
