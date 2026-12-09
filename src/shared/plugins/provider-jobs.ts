import type {
  PluginProviderJobFile,
  PluginProviderJobManifest,
  PluginProviderJobProgress,
} from "./types.js";

const MAX_JOB_FILES = 20_000;
const MAX_PATH_LENGTH = 4_096;
const MAX_MANIFEST_PATH_BYTES = 8 * 1024 * 1024;
const MAX_PHASE_LENGTH = 120;
const MAX_SAFE_BYTES = Number.MAX_SAFE_INTEGER;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSafeInteger = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= MAX_SAFE_BYTES;

/** A manifest path is relative to the job destination and cannot escape it. */
export const isSafeManifestPath = (value: string): boolean => {
  if (value.length === 0 || value.length > MAX_PATH_LENGTH) return false;
  if (value.includes("\0")) return false;
  if (value.startsWith("/") || /^[A-Za-z]:/.test(value)) return false;
  if (value.includes("\\")) return false;

  return value
    .split("/")
    .every(
      (segment) => segment.length > 0 && segment !== "." && segment !== ".."
    );
};

const optionalAbsolutePath = (value: unknown, field: string): string | null => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > MAX_PATH_LENGTH) {
    throw new Error(`plugin/provider-job-invalid:${field}`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new Error(`plugin/provider-job-invalid:${field}`);
  }
  return trimmed;
};

const optionalSha256 = (value: unknown): string | null => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("plugin/provider-job-invalid:sha256");
  }
  return value.toLowerCase();
};

const normalizeFile = (raw: unknown): PluginProviderJobFile => {
  if (!isRecord(raw)) throw new Error("plugin/provider-job-invalid:file");
  if (typeof raw.path !== "string" || !isSafeManifestPath(raw.path)) {
    throw new Error("plugin/provider-job-invalid:file-path");
  }
  const sizeBytes =
    raw.sizeBytes === undefined || raw.sizeBytes === null
      ? null
      : isSafeInteger(raw.sizeBytes)
        ? raw.sizeBytes
        : (() => {
            throw new Error("plugin/provider-job-invalid:file-size");
          })();

  return {
    path: raw.path,
    sizeBytes: sizeBytes ?? null,
    sha256: optionalSha256(raw.sha256),
  };
};

/**
 * Validates the closed installed-file record a provider returns. Nothing in the
 * manifest is trusted: paths stay relative to the destination, sizes and hashes
 * have fixed shapes, and the host separately checks absolute install paths.
 */
export const normalizeProviderJobManifest = (
  raw: unknown
): PluginProviderJobManifest => {
  if (!isRecord(raw) || !Array.isArray(raw.files)) {
    throw new Error("plugin/provider-job-invalid:manifest");
  }
  if (raw.files.length > MAX_JOB_FILES) {
    throw new Error("plugin/provider-job-invalid:too-many-files");
  }

  const seen = new Set<string>();
  const encoder = new TextEncoder();
  let pathBytes = 0;
  const files = raw.files.map((entry) => {
    const file = normalizeFile(entry);
    if (seen.has(file.path)) {
      throw new Error("plugin/provider-job-invalid:duplicate-file");
    }
    pathBytes += encoder.encode(file.path).byteLength;
    if (pathBytes > MAX_MANIFEST_PATH_BYTES) {
      throw new Error("plugin/provider-job-invalid:manifest-too-large");
    }
    seen.add(file.path);
    return file;
  });

  const installedSizeInBytes =
    raw.installedSizeInBytes === undefined || raw.installedSizeInBytes === null
      ? null
      : isSafeInteger(raw.installedSizeInBytes)
        ? raw.installedSizeInBytes
        : (() => {
            throw new Error("plugin/provider-job-invalid:installed-size");
          })();

  const sum = files.reduce((total, file) => {
    const size = file.sizeBytes ?? 0;
    if (total + size > MAX_SAFE_BYTES) {
      throw new Error("plugin/provider-job-invalid:size-overflow");
    }
    return total + size;
  }, 0);

  if (installedSizeInBytes !== null && sum > installedSizeInBytes) {
    throw new Error("plugin/provider-job-invalid:installed-size");
  }

  const version =
    raw.version === undefined || raw.version === null
      ? null
      : typeof raw.version === "string" &&
          raw.version.trim().length > 0 &&
          raw.version.length <= 100
        ? raw.version.trim()
        : (() => {
            throw new Error("plugin/provider-job-invalid:version");
          })();

  return {
    files,
    executablePath: optionalAbsolutePath(raw.executablePath, "executable-path"),
    installFolder: optionalAbsolutePath(raw.installFolder, "install-folder"),
    installedSizeInBytes,
    version,
  };
};

/** Validates real byte progress; speed and ETA are computed by the host. */
export const normalizeProviderJobProgress = (
  raw: unknown
): PluginProviderJobProgress => {
  if (!isRecord(raw)) throw new Error("plugin/provider-job-invalid:progress");
  if (!isSafeInteger(raw.processedBytes)) {
    throw new Error("plugin/provider-job-invalid:processed-bytes");
  }
  const totalBytes =
    raw.totalBytes === undefined || raw.totalBytes === null
      ? null
      : isSafeInteger(raw.totalBytes)
        ? raw.totalBytes
        : (() => {
            throw new Error("plugin/provider-job-invalid:total-bytes");
          })();

  if (totalBytes !== null && raw.processedBytes > totalBytes) {
    throw new Error("plugin/provider-job-invalid:progress-over-total");
  }

  const phase =
    raw.phase === undefined || raw.phase === null
      ? "downloading"
      : typeof raw.phase === "string" &&
          raw.phase.trim().length > 0 &&
          raw.phase.length <= MAX_PHASE_LENGTH
        ? raw.phase.trim()
        : (() => {
            throw new Error("plugin/provider-job-invalid:phase");
          })();

  return { phase, processedBytes: raw.processedBytes, totalBytes };
};

/** Safe display title for a provider-built destination. */
export const providerJobFolderName = (title: string): string => {
  const cleaned = title
    // Remove Windows-reserved punctuation and ASCII control characters.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 120);

  return cleaned || "GNF game";
};
