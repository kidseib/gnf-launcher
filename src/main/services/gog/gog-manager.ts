import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import axios from "axios";
import { safeStorage } from "electron";

import { downloadToFile } from "@main/services/download-to-file";
import { logger } from "@main/services/logger";
import { WindowManager } from "@main/services/window-manager";
import { SystemPath } from "@main/services/system-path";
import { SevenZip } from "@main/services/7zip";
import {
  describeGogError,
  exchangeGogCode,
  fetchGogAccount,
  fetchGogOwnedGames,
  GogError,
  describeGogErrorCode,
  refreshGogTokens,
  resolveGogEndpoints,
  resolveGogInstaller,
  type GogFetchJson,
  type GogOwnedGame,
} from "./gog-api.js";
import {
  buildGogAuthUrlWithRedirect,
  resolveGogRedirectUri,
} from "./gog-auth-callback.js";
import {
  describeGogInstallError,
  gogInstallDestination,
  installGogGame,
  isGogInstallFolder,
  isGogManagedFolder,
  mergeGogLibrary,
  normalizeGogInstallRecords,
  uninstallGogGame,
  type GogInstallIo,
  type GogInstallProgress,
  type GogInstallRecord,
  type GogInstallRecords,
  type GogLibraryEntry,
} from "./gog-install.js";
import {
  GogSessionStore,
  describeGogSessionState,
  isGogSessionExpired,
  type GogAccountStatus,
  type GogSession,
  type GogSessionIo,
} from "./gog-session.js";
import type { GogSignInResult } from "@types";

const LIBRARY_CACHE_MS = 10 * 60 * 1000;

interface GogState {
  lastSyncedAt: string | null;
  libraryCount: number | null;
  /** Set only when GOG rejected a refresh, so a reload can say why. */
  expiredAt: string | null;
}

const gogDir = () => path.join(SystemPath.getPath("userData"), "gog");
const sessionPath = () => path.join(gogDir(), "session.bin");
const installsPath = () => path.join(gogDir(), "installs.json");
const statePath = () => path.join(gogDir(), "state.json");
const workDir = () => path.join(gogDir(), "downloads");

export const getGogInstallRoot = () => path.join(gogDir(), "installs");

/** The one folder GNF may write a GOG build into. */
export const getGogInstallDestination = (objectId: string) =>
  gogInstallDestination(getGogInstallRoot(), objectId);

const createSessionIo = (): GogSessionIo => ({
  read: async () => {
    try {
      return await fsp.readFile(sessionPath(), "utf8");
    } catch {
      return null;
    }
  },
  write: async (ciphertext) => {
    await fsp.mkdir(gogDir(), { recursive: true });
    const temporary = `${sessionPath()}.tmp`;
    await fsp.writeFile(temporary, ciphertext, "utf8");
    await fsp.rename(temporary, sessionPath());
  },
  clear: async () => {
    await fsp.rm(sessionPath(), { force: true });
  },
  encrypt: (plaintext) => {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("gog/secure-storage-unavailable");
    }
    return safeStorage.encryptString(plaintext).toString("base64");
  },
  decrypt: (ciphertext) =>
    safeStorage.decryptString(Buffer.from(ciphertext, "base64")),
});

const sessionStore = new GogSessionStore(createSessionIo());

/**
 * A single HTTP seam for the whole GOG module. Tokens travel in the query
 * string exactly as GOG requires; nothing here logs a URL.
 */
export const gogFetchJson: GogFetchJson = async (url, init) => {
  const response = await axios.request<string>({
    url,
    method: init?.method ?? "GET",
    headers: {
      accept: "application/json",
      "user-agent": "GNF-Launcher",
      ...(init?.headers ?? {}),
    },
    timeout: 25_000,
    responseType: "text",
    validateStatus: () => true,
    transformResponse: [(data: unknown) => data],
  });
  const body =
    typeof response.data === "string"
      ? response.data
      : JSON.stringify(response.data ?? null);
  return { status: response.status, body };
};

let libraryCache:
  | { at: number; userId: string; games: GogOwnedGame[] }
  | undefined;

const readState = async (): Promise<GogState> => {
  try {
    const parsed = JSON.parse(await fsp.readFile(statePath(), "utf8")) as {
      lastSyncedAt?: unknown;
      libraryCount?: unknown;
      expiredAt?: unknown;
    };
    return {
      lastSyncedAt:
        typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
      libraryCount:
        typeof parsed.libraryCount === "number" &&
        Number.isFinite(parsed.libraryCount)
          ? parsed.libraryCount
          : null,
      expiredAt: typeof parsed.expiredAt === "string" ? parsed.expiredAt : null,
    };
  } catch {
    return { lastSyncedAt: null, libraryCount: null, expiredAt: null };
  }
};

const writeState = async (state: GogState) => {
  await fsp.mkdir(gogDir(), { recursive: true });
  const target = statePath();
  const temporary = `${target}.tmp`;
  await fsp.writeFile(temporary, JSON.stringify(state), "utf8");
  await fsp.rename(temporary, target);
};

const markSessionExpired = async () => {
  const state = await readState();
  await writeState({ ...state, expiredAt: new Date().toISOString() });
};

const clearSessionExpired = async () => {
  const state = await readState();
  if (!state.expiredAt) return;
  await writeState({ ...state, expiredAt: null });
};

export const readGogInstallRecords = async (): Promise<GogInstallRecords> => {
  try {
    const raw: unknown = JSON.parse(await fsp.readFile(installsPath(), "utf8"));
    const records = normalizeGogInstallRecords(raw);
    // A record is a filesystem capability: uninstall deletes this folder. A
    // hand-edited, migrated or hostile record outside the managed root is
    // ignored instead of being allowed to delete something else.
    const root = getGogInstallRoot();
    return Object.fromEntries(
      Object.entries(records).filter(([objectId, record]) =>
        isGogInstallFolder(root, objectId, record.installFolder)
      )
    );
  } catch {
    return {};
  }
};

const writeGogInstallRecords = async (records: GogInstallRecords) => {
  await fsp.mkdir(gogDir(), { recursive: true });
  const temporary = `${installsPath()}.tmp`;
  await fsp.writeFile(temporary, JSON.stringify(records, null, 2), "utf8");
  await fsp.rename(temporary, installsPath());
};

const sha256File = (filePath: string) =>
  new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });

const isRunExecutable = (name: string) =>
  /\.(exe|com|bat|sh|appimage)$/i.test(name) &&
  !/unins|setup|installer|crash|redist|vcredist|directx|dxsetup/i.test(name);

/**
 * GOG payloads are installers, not laid-out game folders, so the executable is
 * chosen by size after excluding the obvious setup helpers.
 */
const pickGogExecutable = async (directory: string): Promise<string | null> => {
  const candidates: Array<{ filePath: string; size: number; depth: number }> =
    [];
  const walk = async (current: string, depth: number) => {
    if (depth > 4) return;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !isRunExecutable(entry.name)) continue;
      const stat = await fsp.stat(full).catch(() => null);
      if (!stat) continue;
      candidates.push({ filePath: full, size: stat.size, depth });
    }
  };
  await walk(directory, 0);
  if (candidates.length === 0) return null;
  candidates.sort(
    (left, right) => right.size - left.size || left.depth - right.depth
  );
  return candidates[0]?.filePath ?? null;
};

const createInstallIo = ({
  jobProgress,
}: {
  jobProgress?: (progress: GogInstallProgress) => void;
}): GogInstallIo => ({
  download: async (url, destination, onProgress) => {
    await downloadToFile(url, destination, (loaded, total) => {
      onProgress(loaded, total);
      if (jobProgress && total) {
        jobProgress({
          phase: "downloading",
          loaded,
          total,
          fraction: Math.min(loaded / total, 1),
        });
      }
    });
  },
  sha256: sha256File,
  size: async (filePath) => (await fsp.stat(filePath)).size,
  extract: async (archivePath, outputDir, onProgress) => {
    await SevenZip.extractFile(
      { filePath: archivePath, outputPath: outputDir },
      (progress) => onProgress((progress.percent ?? 0) / 100)
    );
  },
  remove: async (target) => {
    await fsp.rm(target, { recursive: true, force: true });
  },
  rename: async (from, to) => {
    await fsp.rename(from, to);
  },
  exists: async (target) =>
    fsp
      .access(target)
      .then(() => true)
      .catch(() => false),
  findExecutable: pickGogExecutable,
});

const endpoints = () => resolveGogEndpoints();

const refreshExpiredSession = async (
  session: GogSession
): Promise<GogSession | null> => {
  if (!session.refreshToken) {
    await sessionStore.clear();
    await markSessionExpired();
    return null;
  }
  try {
    const tokens = await refreshGogTokens({
      refreshToken: session.refreshToken,
      fetchJson: gogFetchJson,
      endpoints: endpoints(),
    });
    const next: GogSession = {
      ...session,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? session.refreshToken,
      expiresAt: tokens.expiresAt,
    };
    await sessionStore.save(next);
    logger.info("[gog] session refreshed");
    return next;
  } catch (error) {
    logger.warn(`[gog] session refresh failed: ${describeGogError(error)}`);
    // A rejected refresh token means the account really has to reconnect. A
    // network or GOG outage must not throw the encrypted credentials away, so
    // the next status or library read can retry the same refresh.
    if (error instanceof GogError && error.code === "gog/session-expired") {
      await sessionStore.clear();
      await markSessionExpired();
      return null;
    }
    throw error;
  }
};

/**
 * GOG rotates the refresh token on every exchange. The status card, the library
 * read and the provider import can all see the same expired session at once;
 * two parallel refreshes then race, the loser presents a token that was just
 * rotated away, and GOG rejects it. One in-flight refresh is shared by every
 * caller, which is what made the first sync attempt fail and a later retry
 * succeed.
 */
let sessionRefreshInFlight: Promise<GogSession | null> | null = null;

/** One refresh at a time, whatever triggered it. */
const refreshSessionOnce = (session: GogSession) => {
  if (!sessionRefreshInFlight) {
    sessionRefreshInFlight = refreshExpiredSession(session).finally(() => {
      sessionRefreshInFlight = null;
    });
  }
  return sessionRefreshInFlight;
};

/**
 * Refreshes an expired token and, when the refresh itself is rejected, signs the
 * profile out instead of retrying with a dead token forever.
 */
const readSession = async (): Promise<GogSession | null> => {
  const session = await sessionStore.load();
  if (!session) return null;
  if (!isGogSessionExpired(session)) return session;
  return refreshSessionOnce(session);
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const TRANSIENT_GOG_ERRORS = new Set([
  "gog/offline",
  "gog/rate-limited",
  "gog/bad-response",
]);

/**
 * Three attempts, two short waits. Only a transient failure is retried; a
 * rejected session or a bad code is reported at once so the user is not left
 * watching pointless retries.
 */
const fetchGogOwnedGamesWithRetry = async ({
  accessToken,
  userId,
}: {
  accessToken: string;
  userId: string;
}): Promise<GogOwnedGame[]> => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fetchGogOwnedGames({
        accessToken,
        userId,
        fetchJson: gogFetchJson,
        endpoints: endpoints(),
      });
    } catch (error) {
      lastError = error;
      if (
        !(error instanceof GogError) ||
        !TRANSIENT_GOG_ERRORS.has(error.code) ||
        attempt === 2
      ) {
        throw error;
      }
      await wait(attempt === 0 ? 400 : 1_200);
    }
  }
  throw lastError;
};

export const getGogAccountStatus = async (): Promise<GogAccountStatus> => {
  const stored = await sessionStore.load();
  let state = await readState();
  const base = () => ({
    libraryCount: state.libraryCount,
    lastSyncedAt: state.lastSyncedAt,
  });

  if (!stored) {
    // A rejected refresh deliberately keeps this marker after the encrypted
    // blob is gone, so a reload still explains why the user has to sign in.
    if (state.expiredAt) {
      return describeGogSessionState(null, {
        ...base(),
        state: "expired",
        error: describeGogErrorCode("gog/session-expired"),
      });
    }
    return describeGogSessionState(null, { ...base(), state: "signed-out" });
  }

  try {
    const session = await readSession();
    state = await readState();
    if (!session) {
      return describeGogSessionState(null, {
        ...base(),
        state: "expired",
        username: stored.username,
        error: describeGogErrorCode("gog/session-expired"),
      });
    }
    if (state.expiredAt) await clearSessionExpired();
    return describeGogSessionState(session, {
      ...base(),
      state: "connected",
    });
  } catch (error) {
    const message = describeGogError(error);
    return describeGogSessionState(null, {
      ...base(),
      state: "error",
      username: stored.username,
      error: message,
    });
  }
};

/**
 * `callbackUrl` is the loopback page GNF's sign-in window listens on. A normal
 * launch keeps GOG's registered redirect, so the flow stays the one GOG
 * documents; a fixture run uses the loopback end to end.
 */
export const getGogAuthUrl = (callbackUrl: string | null = null) =>
  buildGogAuthUrlWithRedirect(
    endpoints(),
    resolveGogRedirectUri({ callbackUrl, auth: endpoints().auth })
  );

export const completeGogSignIn = async (
  code: string
): Promise<GogAccountStatus> => {
  const tokens = await exchangeGogCode({
    code,
    fetchJson: gogFetchJson,
    endpoints: endpoints(),
  });
  const account = await fetchGogAccount({
    accessToken: tokens.accessToken,
    userId: tokens.userId,
    fetchJson: gogFetchJson,
    endpoints: endpoints(),
  });
  const session: GogSession = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    userId: tokens.userId ?? account.userId,
    username: account.username,
  };
  await sessionStore.save(session);
  await clearSessionExpired();
  libraryCache = undefined;
  logger.info(`[gog] account connected as ${account.username}`);
  return getGogAccountStatus();
};

/**
 * Sign-in started outside the renderer (the window GNF opens) finishes in the
 * main process. Telling the app windows lets the GOG card refresh itself
 * instead of waiting for a focus event, and withdrawing focus from the
 * sign-in window is what "return to GNF" means here.
 */
export const notifyGogSignInFinished = (result: GogSignInResult) => {
  WindowManager.sendToAppWindows("on-gog-sign-in-finished", result);
  WindowManager.mainWindow?.show();
  WindowManager.mainWindow?.focus();
};

export const signOutGog = async (): Promise<GogAccountStatus> => {
  await sessionStore.clear();
  await clearSessionExpired();
  libraryCache = undefined;
  logger.info("[gog] account disconnected");
  return getGogAccountStatus();
};

const requireSession = async (): Promise<GogSession> => {
  const session = await readSession();
  if (!session || !session.userId) {
    throw new GogError(
      "gog/not-signed-in",
      describeGogErrorCode("gog/not-signed-in")
    );
  }
  return session;
};

export const fetchGogLibrary = async ({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<GogOwnedGame[]> => {
  const session = await requireSession();
  const cached = libraryCache;
  if (
    !refresh &&
    cached &&
    cached.userId === session.userId &&
    Date.now() - cached.at < LIBRARY_CACHE_MS
  ) {
    return cached.games;
  }
  let games: GogOwnedGame[];
  try {
    games = await fetchGogOwnedGamesWithRetry({
      accessToken: session.accessToken,
      userId: session.userId ?? "",
    });
  } catch (error) {
    // A 401/403 on a clock-valid token is a rejected session too, not only
    // an expired one. Refresh once and retry before making the user reconnect;
    // GOG can reject an access token after a server-side revoke even though
    // its stored expiry has not passed.
    if (error instanceof GogError && error.code === "gog/session-expired") {
      if (session.refreshToken) {
        try {
          const refreshed = await refreshSessionOnce(session);
          if (refreshed) {
            games = await fetchGogOwnedGamesWithRetry({
              accessToken: refreshed.accessToken,
              userId: refreshed.userId ?? "",
            });
            libraryCache = {
              at: Date.now(),
              userId: refreshed.userId ?? "",
              games,
            };
            return games;
          }
        } catch (refreshError) {
          // A refresh outage is not a rejected session. Keep the encrypted
          // credentials so the next sync can try again; only GOG saying the
          // refresh token is dead clears them below.
          if (
            !(
              refreshError instanceof GogError &&
              refreshError.code === "gog/session-expired"
            )
          ) {
            throw refreshError;
          }
        }
      }
      await sessionStore.clear();
      await markSessionExpired();
    }
    throw error;
  }
  libraryCache = { at: Date.now(), userId: session.userId ?? "", games };
  return games;
};

/** Latest installer version per installed game, for update detection. */
const latestInstalledVersions = async (
  records: GogInstallRecords
): Promise<Record<string, string | null>> => {
  let session: GogSession | null;
  try {
    session = await readSession();
  } catch {
    // A refresh outage is already reported by the library read; version checks
    // simply stay unknown instead of inventing an update state.
    return {};
  }
  const versions: Record<string, string | null> = {};
  if (!session) return versions;
  for (const objectId of Object.keys(records)) {
    try {
      const installer = await resolveGogInstaller({
        productId: objectId,
        accessToken: session.accessToken,
        fetchJson: gogFetchJson,
        endpoints: endpoints(),
      });
      versions[objectId] = installer.version;
    } catch {
      versions[objectId] = null;
    }
  }
  return versions;
};

const isHealthyInstall = async (record: GogInstallRecord) => {
  try {
    const folder = await fsp.stat(record.installFolder);
    if (!folder.isDirectory()) return false;
    if (!record.executablePath) return true;
    const relative = path.relative(
      path.resolve(record.installFolder),
      path.resolve(record.executablePath)
    );
    if (
      relative.length === 0 ||
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      return false;
    }
    const executable = await fsp.stat(record.executablePath);
    return executable.isFile();
  } catch {
    return false;
  }
};

export const getGogLibraryEntries = async ({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<GogLibraryEntry[]> => {
  const owned = await fetchGogLibrary({ refresh });
  const records = await readGogInstallRecords();
  const versions = await latestInstalledVersions(records);
  // A record is only a claim that a folder exists. A folder deleted outside
  // GNF, or an executable that disappeared, must show Not installed instead
  // of a stale Installed badge; the record stays until it is removed.
  const healthy: GogInstallRecords = {};
  for (const [objectId, record] of Object.entries(records)) {
    if (await isHealthyInstall(record)) healthy[objectId] = record;
  }
  const entries = mergeGogLibrary({
    owned,
    records: healthy,
    latestVersions: versions,
  });
  // A cached read is not a sync. Only a real network read records Last
  // synced; a cached read must not make that timestamp look fresh.
  if (refresh) {
    const state: GogState = {
      lastSyncedAt: new Date().toISOString(),
      libraryCount: entries.length,
      // A network read only succeeds with a live session, so this is also a
      // natural point to drop a stale expiry marker.
      expiredAt: null,
    };
    await writeState(state);
  }
  return entries;
};

export const installGogProduct = async ({
  productId,
  title,
  destination,
  onProgress,
}: {
  productId: string;
  title: string;
  destination: string;
  onProgress?: (progress: GogInstallProgress) => void;
}): Promise<GogInstallRecord> => {
  const session = await requireSession();
  if (
    destination !== getGogInstallDestination(productId) ||
    !isGogManagedFolder(getGogInstallRoot(), destination)
  ) {
    throw new GogError(
      "gog/managed-folder",
      describeGogErrorCode("gog/managed-folder")
    );
  }
  await fsp.mkdir(getGogInstallRoot(), { recursive: true });
  const records = await readGogInstallRecords();
  const installer = await resolveGogInstaller({
    productId,
    accessToken: session.accessToken,
    fetchJson: gogFetchJson,
    endpoints: endpoints(),
  });
  const replace = Boolean(records[productId]);
  const record = await installGogGame({
    plan: {
      ...installer,
      objectId: productId,
      title: installer.title || title,
    },
    destination,
    workDir: workDir(),
    records,
    io: createInstallIo({ jobProgress: onProgress }),
    replace,
    onProgress,
  });
  await writeGogInstallRecords(records);
  logger.info(
    `[gog] installed ${record.title} ${record.version ?? "(unknown version)"} into ${record.installFolder}`
  );
  libraryCache = undefined;
  return record;
};

export const uninstallGogProduct = async ({
  objectId,
}: {
  objectId: string;
}): Promise<boolean> => {
  const records = await readGogInstallRecords();
  const record = records[objectId];
  if (!record) return false;
  if (
    !isGogInstallFolder(getGogInstallRoot(), objectId, record.installFolder)
  ) {
    throw new GogError(
      "gog/managed-folder",
      describeGogErrorCode("gog/managed-folder")
    );
  }
  const removed = await uninstallGogGame({
    objectId,
    records,
    io: createInstallIo({}),
  });
  if (removed) {
    await writeGogInstallRecords(records);
    logger.info(`[gog] uninstalled ${record?.title ?? objectId}`);
  }
  return removed;
};

/** Provider-facing view: owned games plus their install state. */
export const getGogProviderGames = async (): Promise<{
  games: Array<{
    objectId: string;
    title: string;
    coverImageUrl: string | null;
    iconUrl: string | null;
    installed: boolean;
    executablePath: string | null;
    installFolder: string | null;
    providerVersion: string | null;
  }>;
  skipped: number;
}> => {
  const entries = await getGogLibraryEntries({ refresh: true });
  const owned = await fetchGogLibrary();
  const byId = new Map(owned.map((game) => [game.objectId, game]));
  const games = entries.map((entry) => ({
    objectId: entry.objectId,
    title: entry.title,
    coverImageUrl: byId.get(entry.objectId)?.coverImageUrl ?? null,
    iconUrl: byId.get(entry.objectId)?.iconUrl ?? null,
    installed: entry.installed,
    executablePath: entry.executablePath,
    installFolder: entry.installFolder,
    providerVersion: entry.version,
  }));
  return { games, skipped: 0 };
};

export const describeGogActionError = (error: unknown) =>
  describeGogInstallError(error);

/** Test seam. */
export const resetGogCaches = () => {
  libraryCache = undefined;
};
