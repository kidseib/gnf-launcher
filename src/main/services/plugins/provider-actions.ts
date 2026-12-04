import fs from "node:fs";
import path from "node:path";

import type { GameShop } from "@types";
import type { PluginProviderActionResult } from "../../../shared/plugins/types.js";
import { normalizeProviderJobManifest } from "../../../shared/plugins/provider-jobs.js";

/**
 * External schemes a provider may hand back to the operating system. HTTPS is
 * always allowed for a store page; a native launcher scheme is allowed only
 * for the shop that owns it, so an itch provider cannot open a Steam URL.
 */
const STORE_PROTOCOLS: Partial<Record<GameShop, readonly string[]>> = {
  itch: ["itch:"],
  steam: ["steam:"],
  epic: ["com.epicgames.launcher:"],
};

const MAX_URL_LENGTH = 2_048;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const normalizeString = (
  value: unknown,
  field: string,
  maxLength: number
): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error(`plugin/provider-action-invalid:${field}`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new Error(`plugin/provider-action-invalid:${field}`);
  }
  return trimmed;
};

/**
 * Validates the closed result surface sent by a provider. Nothing else crosses
 * the host boundary, so a provider cannot request an arbitrary process spawn or
 * a filesystem operation through an action result.
 */
export const normalizeProviderActionResult = (
  raw: unknown,
  shop: GameShop
): PluginProviderActionResult => {
  if (!isRecord(raw) || typeof raw.kind !== "string") {
    throw new Error("plugin/provider-action-invalid:result");
  }

  switch (raw.kind) {
    case "launch": {
      const executablePath = normalizeString(
        raw.executablePath,
        "executablePath",
        4_096
      );
      return {
        kind: "launch",
        ...(executablePath ? { executablePath } : {}),
      };
    }
    case "external": {
      const url = normalizeString(raw.url, "url", MAX_URL_LENGTH);
      if (!url) throw new Error("plugin/provider-action-invalid:url");
      validateProviderExternalUrl(url, shop);
      return { kind: "external", url };
    }
    case "installed": {
      return {
        kind: "installed",
        manifest: normalizeProviderJobManifest(raw.manifest),
      };
    }
    case "uninstalled":
      return { kind: "uninstalled" };
    case "cancelled":
      return { kind: "cancelled" };
    case "failed": {
      const message = normalizeString(raw.message, "message", 2_000);
      if (!message) throw new Error("plugin/provider-action-invalid:message");
      return { kind: "failed", message };
    }
    case "message": {
      const message = normalizeString(raw.message, "message", 500);
      if (!message) throw new Error("plugin/provider-action-invalid:message");
      return { kind: "message", message };
    }
    case "none":
      return { kind: "none" };
    default:
      throw new Error("plugin/provider-action-invalid:kind");
  }
};

export const validateProviderExternalUrl = (
  rawUrl: string,
  shop: GameShop
): URL => {
  if (rawUrl.length > MAX_URL_LENGTH) {
    throw new Error("plugin/provider-action-url-too-long");
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("plugin/provider-action-invalid:url");
  }

  if (url.username || url.password) {
    throw new Error("plugin/provider-action-url-credentials");
  }
  if (url.protocol === "https:") return url;

  const allowedProtocols = STORE_PROTOCOLS[shop] ?? [];
  if (!allowedProtocols.includes(url.protocol)) {
    throw new Error("plugin/provider-action-url-protocol");
  }
  return url;
};

const canonicalPath = (candidate: string): string => {
  try {
    return fs.realpathSync.native(candidate);
  } catch {
    return path.resolve(candidate);
  }
};

export const isPathInside = (candidate: string, parent: string): boolean => {
  const canonicalParent = canonicalPath(parent);
  const canonicalCandidate = canonicalPath(candidate);
  const relative = path.relative(canonicalParent, canonicalCandidate);

  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
};

export interface ProviderLaunchTarget {
  executablePath?: string | null;
  installFolder?: string | null;
  storedExecutablePath?: string | null;
}

/**
 * Resolves the executable a provider asked to launch. A provider may omit the
 * path to use the library's installed executable, or provide a path that is
 * inside the game's install folder. It may never launch an arbitrary file.
 */
export const resolveProviderLaunchExecutable = (
  target: ProviderLaunchTarget,
  requestedPath?: string
): string => {
  const stored = target.storedExecutablePath?.trim() || null;
  const candidate = requestedPath?.trim() || stored;

  if (!candidate) {
    throw new Error("plugin/provider-action-no-executable");
  }
  if (candidate.includes("\0")) {
    throw new Error("plugin/provider-action-invalid:executablePath");
  }

  let stats: fs.Stats;
  try {
    stats = fs.statSync(candidate);
  } catch {
    throw new Error("plugin/provider-action-executable-missing");
  }
  if (!stats.isFile()) {
    throw new Error("plugin/provider-action-executable-missing");
  }

  const installFolder = target.installFolder?.trim();
  if (installFolder) {
    if (!isPathInside(candidate, installFolder)) {
      throw new Error("plugin/provider-action-executable-outside-install");
    }
    return canonicalPath(candidate);
  }

  if (stored && canonicalPath(stored) === canonicalPath(candidate)) {
    return canonicalPath(candidate);
  }

  throw new Error("plugin/provider-action-executable-not-owned");
};
