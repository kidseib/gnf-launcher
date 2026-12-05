import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import axios from "axios";

import { downloadToFile } from "@main/services/download-to-file";
import { logger } from "@main/services/logger";
import { SystemPath } from "@main/services/system-path";
import { SevenZip } from "@main/services/7zip";
import {
  describeItchError,
  describeItchErrorCode,
  fetchItchAccount,
  fetchItchOwnedGames,
  resolveItchEndpoints,
  resolveItchUpload,
  ItchError,
  type ItchFetchJson,
  type ItchOwnedGame,
} from "./itch-api.js";
import {
  clearStoredItchApiKey,
  readStoredItchApiKey,
  storeItchApiKey,
} from "./itch-credentials.js";
import {
  installStaged,
  mergeStagedLibrary,
  normalizeStagedRecords,
  uninstallStaged,
  type StagedInstallIo,
  type StagedInstallProgress,
  type StagedInstallRecord,
  type StagedInstallRecords,
  type StagedLibraryEntry,
  type StagedInstallSentences,
} from "../staged-install/engine.js";

const LIBRARY_CACHE_MS = 10 * 60 * 1000;

export interface ItchAccountStatus {
  connected: boolean;
  username: string | null;
  userId: string | null;
  gamesCount: number | null;
  lastSyncedAt: string | null;
  /** One actionable sentence, never a raw code. */
  error: string | null;
}

interface ItchState {
  username: string | null;
  userId: string | null;
  lastSyncedAt: string | null;
  libraryCount: number | null;
}

const itchDir = () => path.join(SystemPath.getPath("userData"), "itch");
const installsPath = () => path.join(itchDir(), "installs.json");
const statePath = () => path.join(itchDir(), "account.json");
const workDir = () => path.join(itchDir(), "downloads");
const gamesRoot = () => path.join(itchDir(), "games");

export const getItchInstallRoot = () => gamesRoot();

const endpoints = () => resolveItchEndpoints();

/**
 * One HTTP seam for itch. The API key only ever appears in an Authorization
 * header; URLs here never carry it, so nothing logs a secret.
 */
export const itchFetchJson: ItchFetchJson = async (url, init) => {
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

const emptyState = (): ItchState => ({
  username: null,
  userId: null,
  lastSyncedAt: null,
  libraryCount: null,
});

const readState = async (): Promise<ItchState> => {
  try {
    const parsed = JSON.parse(await fsp.readFile(statePath(), "utf8")) as {
      username?: unknown;
      userId?: unknown;
      lastSyncedAt?: unknown;
      libraryCount?: unknown;
    };
    return {
      username: typeof parsed.username === "string" ? parsed.username : null,
      userId: typeof parsed.userId === "string" ? parsed.userId : null,
      lastSyncedAt:
        typeof parsed.lastSyncedAt === "string" ? parsed.lastSyncedAt : null,
      libraryCount:
        typeof parsed.libraryCount === "number" &&
        Number.isFinite(parsed.libraryCount)
          ? parsed.libraryCount
          : null,
    };
  } catch {
    return emptyState();
  }
};

const writeState = async (state: ItchState) => {
  await fsp.mkdir(itchDir(), { recursive: true });
  const temporary = `${statePath()}.tmp`;
  await fsp.writeFile(temporary, JSON.stringify(state, null, 2), "utf8");
  await fsp.rename(temporary, statePath());
};

export const readItchInstallRecords =
  async (): Promise<StagedInstallRecords> => {
    try {
      const raw: unknown = JSON.parse(
        await fsp.readFile(installsPath(), "utf8")
      );
      return normalizeStagedRecords(raw, (key) => /^[1-9]\d{0,19}$/.test(key));
    } catch {
      return {};
    }
  };

const writeItchInstallRecords = async (records: StagedInstallRecords) => {
  await fsp.mkdir(itchDir(), { recursive: true });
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
 * itch uploads vary: some are laid-out game folders, some are archives with an
 * installer next to the game. Prefer the largest runnable binary, skipping the
 * obvious setup helpers, exactly like the GOG path.
 */
const pickItchExecutable = async (
  directory: string
): Promise<string | null> => {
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
  jobProgress?: (progress: StagedInstallProgress) => void;
}): StagedInstallIo => ({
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
  findExecutable: pickItchExecutable,
});

const SENTENCES: StagedInstallSentences = {
  // itch.io publishes no archive hash, so an install without a published size
  // is refused rather than trusted.
  "checksum-missing": describeItchErrorCode("itch/bad-response"),
  "checksum-mismatch": describeItchErrorCode("itch/bad-response"),
  "size-mismatch":
    "The downloaded file did not match the size itch.io published, so nothing was installed. Your previous build is untouched — try again.",
  "no-executable":
    "The downloaded itch.io upload contains no runnable game file, so nothing was installed. Your previous build is untouched.",
  "already-installed":
    "This game is already installed. Use Update in the itch.io card to install a newer upload.",
};

let libraryCache:
  | { at: number; userId: string; games: ItchOwnedGame[] }
  | undefined;

const apiKey = () => readStoredItchApiKey();

const requireApiKey = (): string => {
  const key = apiKey();
  if (!key) {
    throw new ItchError(
      "itch/not-connected",
      describeItchErrorCode("itch/not-connected")
    );
  }
  return key;
};

export const getItchAccountStatus = async (): Promise<ItchAccountStatus> => {
  const key = apiKey();
  const state = await readState();
  if (!key) {
    return {
      connected: false,
      username: null,
      userId: null,
      gamesCount: null,
      lastSyncedAt: null,
      error: null,
    };
  }
  return {
    connected: true,
    username: state.username,
    userId: state.userId,
    gamesCount: state.libraryCount,
    lastSyncedAt: state.lastSyncedAt,
    error: null,
  };
};

/**
 * Validates a key and stores it in encrypted app storage. Nothing is persisted
 * when itch rejects the key, so a typo never replaces a working connection.
 */
export const connectItchAccount = async ({
  apiKey: candidate,
}: {
  apiKey: string;
}): Promise<ItchAccountStatus> => {
  const trimmed = candidate.trim();
  if (!trimmed) {
    throw new ItchError(
      "itch/invalid-key",
      describeItchErrorCode("itch/invalid-key")
    );
  }
  const account = await fetchItchAccount({
    apiKey: trimmed,
    fetchJson: itchFetchJson,
    endpoints: endpoints(),
  });
  await storeItchApiKey(trimmed);
  libraryCache = undefined;
  // Count the library now so "Connected as X · N owned games" is immediate.
  const games = await fetchItchOwnedGames({
    apiKey: trimmed,
    fetchJson: itchFetchJson,
    endpoints: endpoints(),
  }).catch(() => null);
  await writeState({
    username: account.username,
    userId: account.userId,
    lastSyncedAt: null,
    libraryCount: games ? games.length : null,
  });
  logger.info(`[itch] account connected as ${account.username}`);
  return getItchAccountStatus();
};

export const disconnectItchAccount = async (): Promise<ItchAccountStatus> => {
  await clearStoredItchApiKey();
  libraryCache = undefined;
  try {
    await fsp.rm(statePath(), { force: true });
  } catch {
    // A missing state file is already disconnected.
  }
  logger.info("[itch] account disconnected");
  return getItchAccountStatus();
};

/**
 * Startup pickup: a key stored by an earlier GNF build (or by this one) is
 * revalidated quietly and the cached identity is refreshed. A revoked key is
 * reported, not silently dropped.
 */
export const refreshItchAccount = async (): Promise<ItchAccountStatus> => {
  const key = apiKey();
  if (!key) return getItchAccountStatus();
  try {
    const account = await fetchItchAccount({
      apiKey: key,
      fetchJson: itchFetchJson,
      endpoints: endpoints(),
    });
    const state = await readState();
    await writeState({
      ...state,
      username: account.username,
      userId: account.userId,
    });
    return getItchAccountStatus();
  } catch (error) {
    // A key that used to work and is now rejected was revoked or regenerated,
    // which is a different instruction than a typo in a fresh key.
    const message =
      error instanceof ItchError && error.code === "itch/invalid-key"
        ? describeItchErrorCode("itch/revoked-key")
        : describeItchError(error);
    logger.warn(`[itch] stored key check failed: ${message}`);
    const status = await getItchAccountStatus();
    return { ...status, error: message };
  }
};

export const fetchItchLibrary = async ({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<ItchOwnedGame[]> => {
  const key = requireApiKey();
  const state = await readState();
  const cached = libraryCache;
  if (
    !refresh &&
    cached &&
    state.userId &&
    cached.userId === state.userId &&
    Date.now() - cached.at < LIBRARY_CACHE_MS
  ) {
    return cached.games;
  }
  const games = await fetchItchOwnedGames({
    apiKey: key,
    fetchJson: itchFetchJson,
    endpoints: endpoints(),
  });
  libraryCache = { at: Date.now(), userId: state.userId ?? "", games };
  return games;
};

/** Latest upload version per installed game, for update detection. */
const latestInstalledVersions = async (
  records: StagedInstallRecords,
  ownedById: Map<string, ItchOwnedGame>
): Promise<Record<string, string | null>> => {
  const key = apiKey();
  const versions: Record<string, string | null> = {};
  if (!key) return versions;
  for (const objectId of Object.keys(records)) {
    try {
      const upload = await resolveItchUpload({
        gameId: objectId,
        title: ownedById.get(objectId)?.title,
        apiKey: key,
        fetchJson: itchFetchJson,
        endpoints: endpoints(),
      });
      versions[objectId] = upload.version;
    } catch {
      versions[objectId] = null;
    }
  }
  return versions;
};

export const getItchLibraryEntries = async ({
  refresh = false,
}: { refresh?: boolean } = {}): Promise<StagedLibraryEntry[]> => {
  const owned = await fetchItchLibrary({ refresh });
  const records = await readItchInstallRecords();
  const byId = new Map(owned.map((game) => [game.objectId, game]));
  const versions = await latestInstalledVersions(records, byId);
  const entries = mergeStagedLibrary({
    owned,
    records,
    latestVersions: versions,
  });
  const state = await readState();
  await writeState({
    ...state,
    lastSyncedAt: new Date().toISOString(),
    libraryCount: entries.length,
  });
  return entries;
};

/**
 * Installed builds without touching the network or the account. Uninstall runs
 * even after a disconnect, so it must not require a key.
 */
export const getItchInstalledEntries = async (): Promise<
  StagedLibraryEntry[]
> => {
  const records = await readItchInstallRecords();
  return mergeStagedLibrary({
    owned: Object.values(records).map((record) => ({
      objectId: record.objectId,
      title: record.title,
    })),
    records,
  });
};

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "itch-game";

export const installItchGame = async ({
  objectId,
  title,
  destination,
  onProgress,
}: {
  objectId: string;
  title: string;
  destination?: string;
  onProgress?: (progress: StagedInstallProgress) => void;
}): Promise<StagedInstallRecord> => {
  const key = requireApiKey();
  const records = await readItchInstallRecords();
  const destinationFolder =
    destination ?? path.join(gamesRoot(), `${objectId}-${slug(title)}`);
  const upload = await resolveItchUpload({
    gameId: objectId,
    title,
    apiKey: key,
    fetchJson: itchFetchJson,
    endpoints: endpoints(),
  });
  const replace = Boolean(records[objectId]);
  const record = await installStaged({
    plan: {
      objectId,
      title,
      fileName: upload.fileName,
      sizeBytes: upload.sizeBytes,
      version: upload.version,
      // itch publishes no archive hash; the engine verifies the byte size.
      sha256: null,
      downloadUrl: upload.downloadUrl,
    },
    destination: destinationFolder,
    workDir: await (async () => {
      await fsp.mkdir(workDir(), { recursive: true });
      return workDir();
    })(),
    records,
    io: createInstallIo({ jobProgress: onProgress }),
    sentences: SENTENCES,
    requireChecksum: false,
    replace,
    onProgress,
  });
  await writeItchInstallRecords(records);
  logger.info(
    `[itch] installed ${record.title} ${record.version ?? "(unknown build)"} into ${record.installFolder}`
  );
  libraryCache = undefined;
  return record;
};

export const uninstallItchGame = async ({
  objectId,
}: {
  objectId: string;
}): Promise<boolean> => {
  const records = await readItchInstallRecords();
  const record = records[objectId];
  const removed = await uninstallStaged({
    objectId,
    records,
    io: createInstallIo({}),
  });
  if (removed) {
    await writeItchInstallRecords(records);
    logger.info(`[itch] uninstalled ${record?.title ?? objectId}`);
  }
  return removed;
};

/** Provider-facing view: owned games plus their install state. */
export const getItchProviderGames = async (): Promise<{
  games: Array<{
    objectId: string;
    title: string;
    coverImageUrl: string | null;
    iconUrl: string | null;
    installed: boolean;
    executablePath: string | null;
    installFolder: string | null;
    providerVersion: string | null;
    latestVersion: string | null;
    updateAvailable: boolean;
  }>;
  skipped: number;
}> => {
  const entries = await getItchLibraryEntries({ refresh: true });
  const owned = await fetchItchLibrary();
  const byId = new Map(owned.map((game) => [game.objectId, game]));
  const games = entries.map((entry) => ({
    objectId: entry.objectId,
    title: entry.title,
    coverImageUrl: byId.get(entry.objectId)?.coverImageUrl ?? null,
    iconUrl: null,
    installed: entry.installed,
    executablePath: entry.executablePath,
    installFolder: entry.installFolder,
    providerVersion: entry.version,
    latestVersion: entry.latestVersion,
    updateAvailable: entry.state === "update-available",
  }));
  return { games, skipped: 0 };
};

export const describeItchActionError = (error: unknown) => {
  const message = describeItchError(error);
  return message;
};

/** Test seam. */
export const resetItchCaches = () => {
  libraryCache = undefined;
};
