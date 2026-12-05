/**
 * itch.io account, library and uploads over itch's HTTPS API.
 *
 * Pure: the caller passes `fetchJson`, so the flow is testable offline against
 * a fixture server. The API key is only ever placed in the Authorization header;
 * nothing here logs or persists it.
 */

export interface ItchEndpoints {
  api: string;
}

const PRODUCTION: ItchEndpoints = { api: "https://api.itch.io" };

/**
 * Test seam: one base URL stands in for itch's API. No normal launch sets it.
 */
export const resolveItchEndpoints = (
  env: Record<string, string | undefined> = process.env
): ItchEndpoints => {
  const override = env.GNF_ITCH_FIXTURE_BASE?.trim();
  if (!override) return { ...PRODUCTION };
  return { api: override.replace(/\/+$/, "") };
};

export const isItchFixtureMode = (
  env: Record<string, string | undefined> = process.env
) => Boolean(env.GNF_ITCH_FIXTURE_BASE?.trim());

export type ItchErrorCode =
  | "itch/not-connected"
  | "itch/invalid-key"
  | "itch/revoked-key"
  | "itch/offline"
  | "itch/rate-limited"
  | "itch/bad-response"
  | "itch/no-upload"
  | "itch/unsupported-platform"
  | "itch/not-owned"
  | "itch/unknown";

export class ItchError extends Error {
  readonly code: ItchErrorCode;

  constructor(code: ItchErrorCode, message: string) {
    super(message);
    this.name = "ItchError";
    this.code = code;
  }
}

const SENTENCES: Record<ItchErrorCode, string> = {
  "itch/not-connected":
    "Connect itch.io in Settings → Integrations before using your itch.io library.",
  "itch/invalid-key":
    "itch.io did not accept that API key. Copy the key from itch.io → Settings → API keys and try again.",
  "itch/revoked-key":
    "Your itch.io API key is no longer accepted. Create a new one and reconnect itch.io in Settings → Integrations.",
  "itch/offline":
    "itch.io could not be reached. Check your connection and try again.",
  "itch/rate-limited":
    "itch.io is limiting requests right now. Wait a minute and try again.",
  "itch/bad-response":
    "itch.io returned a response GNF could not read. Try again later.",
  "itch/no-upload":
    "itch.io has no downloadable upload of this game for this system.",
  "itch/unsupported-platform":
    "itch.io installs are only supported on Windows in this build of GNF.",
  "itch/not-owned":
    "This game is not in the itch.io library of the connected account.",
  "itch/unknown": "The itch.io operation failed. Try again.",
};

export const describeItchErrorCode = (code: ItchErrorCode) => SENTENCES[code];

/** Never returns a key in a message, whatever the failure was. */
export const describeItchError = (error: unknown): string => {
  if (error instanceof ItchError) return error.message;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "EACCES" || code === "EPERM" || code === "ENOSPC") {
    return "GNF could not write the itch.io install. Check the target folder's permissions and free space.";
  }
  if (code === "ENOTFOUND" || code === "ECONNRESET" || code === "ETIMEDOUT") {
    return SENTENCES["itch/offline"];
  }
  const message = error instanceof Error ? error.message : "";
  if (/^itch\//.test(message)) {
    return SENTENCES[message as ItchErrorCode] ?? SENTENCES["itch/unknown"];
  }
  if (
    /^(itch\.io|GNF|Connect itch|Your itch|The downloaded|This game|That itch\.io)\b[^:]*\.$/.test(
      message
    )
  ) {
    return message;
  }
  return SENTENCES["itch/unknown"];
};

export interface ItchHttpResponse {
  status: number;
  body: string;
}

export type ItchFetchJson = (
  url: string,
  init?: { method?: "GET" | "POST"; headers?: Record<string, string> }
) => Promise<ItchHttpResponse>;

const text = (value: unknown, max = 512): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
};

const readJson = async (
  fetchJson: ItchFetchJson,
  url: string,
  init?: { method?: "GET" | "POST"; headers?: Record<string, string> },
  status?: "invalid-key"
): Promise<Record<string, unknown>> => {
  let response: ItchHttpResponse;
  try {
    response = await fetchJson(url, init);
  } catch {
    throw new ItchError("itch/offline", SENTENCES["itch/offline"]);
  }
  if (response.status === 401 || response.status === 403) {
    const code =
      status === "invalid-key" ? "itch/invalid-key" : "itch/revoked-key";
    throw new ItchError(code, SENTENCES[code]);
  }
  if (response.status === 429) {
    throw new ItchError("itch/rate-limited", SENTENCES["itch/rate-limited"]);
  }
  if (response.status === 404) {
    throw Object.assign(
      new ItchError("itch/bad-response", SENTENCES["itch/bad-response"]),
      { notFound: true }
    );
  }
  if (response.status < 200 || response.status >= 300) {
    throw new ItchError(
      response.status >= 500 ? "itch/offline" : "itch/bad-response",
      SENTENCES[response.status >= 500 ? "itch/offline" : "itch/bad-response"]
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    throw new ItchError("itch/bad-response", SENTENCES["itch/bad-response"]);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ItchError("itch/bad-response", SENTENCES["itch/bad-response"]);
  }
  return parsed as Record<string, unknown>;
};

const authHeaders = (apiKey: string, extra: Record<string, string> = {}) => ({
  accept: "application/json",
  authorization: `Bearer ${apiKey}`,
  ...extra,
});

export interface ItchAccount {
  userId: string | null;
  username: string;
}

/** `GET /profile` is the cheapest way to know a key works and who owns it. */
export const fetchItchAccount = async ({
  apiKey,
  fetchJson,
  endpoints,
}: {
  apiKey: string;
  fetchJson: ItchFetchJson;
  endpoints: ItchEndpoints;
}): Promise<ItchAccount> => {
  const payload = await readJson(
    fetchJson,
    `${endpoints.api}/profile`,
    { headers: authHeaders(apiKey) },
    "invalid-key"
  );
  const user =
    payload.user && typeof payload.user === "object"
      ? (payload.user as Record<string, unknown>)
      : payload;
  const username = text(user.username, 128) ?? text(user.display_name, 128);
  if (!username) {
    throw new ItchError("itch/bad-response", SENTENCES["itch/bad-response"]);
  }
  const rawId = user.id;
  return {
    username,
    userId:
      typeof rawId === "number" && Number.isSafeInteger(rawId)
        ? String(rawId)
        : text(rawId, 64),
  };
};

export interface ItchOwnedGame {
  objectId: string;
  title: string;
  coverImageUrl: string | null;
}

const MAX_PAGES = 80;

const httpsUrl = (value: unknown): string | null => {
  const raw = text(value, 2_048);
  if (!raw) return null;
  const normalized = raw.startsWith("//") ? `https:${raw}` : raw;
  try {
    const url = new URL(normalized);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
};

/** `GET /profile/owned-keys`, paged; one entry per owned game. */
export const fetchItchOwnedGames = async ({
  apiKey,
  fetchJson,
  endpoints,
  onPage,
}: {
  apiKey: string;
  fetchJson: ItchFetchJson;
  endpoints: ItchEndpoints;
  onPage?: (count: number) => void;
}): Promise<ItchOwnedGame[]> => {
  const games = new Map<string, ItchOwnedGame>();
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const payload = await readJson(
      fetchJson,
      `${endpoints.api}/profile/owned-keys?page=${page}`,
      { headers: authHeaders(apiKey) }
    );
    const keys = Array.isArray(payload.owned_keys) ? payload.owned_keys : [];
    for (const raw of keys) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const entry = raw as Record<string, unknown>;
      const game =
        entry.game && typeof entry.game === "object"
          ? (entry.game as Record<string, unknown>)
          : null;
      if (!game) continue;
      const id =
        typeof game.id === "number" &&
        Number.isSafeInteger(game.id) &&
        game.id > 0
          ? String(game.id)
          : text(game.id, 64);
      const title = text(game.title, 500);
      if (!id || !title || !/^[1-9]\d{0,19}$/.test(id)) continue;
      if (games.has(id)) continue;
      games.set(id, {
        objectId: id,
        title,
        coverImageUrl:
          httpsUrl(game.cover_url) ??
          httpsUrl(game.coverUrl) ??
          httpsUrl(game.thumb_url),
      });
    }
    onPage?.(games.size);
    const perPage =
      typeof payload.per_page === "number" ? payload.per_page : keys.length;
    if (keys.length === 0 || perPage <= 0 || keys.length < perPage) break;
  }
  return [...games.values()].sort((left, right) =>
    left.title.localeCompare(right.title)
  );
};

export interface ItchUpload {
  uploadId: string;
  fileName: string;
  sizeBytes: number;
  /** itch has no semver: the upload timestamp is the build identity. */
  version: string;
  platform: string | null;
}

const uploadVersion = (value: Record<string, unknown>): string | null =>
  text(value.updated_at, 64) ??
  text(value.created_at, 64) ??
  text(value.published_at, 64);

const uploadPlatform = (value: Record<string, unknown>): string | null => {
  const traits = Array.isArray(value.traits) ? value.traits : [];
  for (const trait of traits) {
    if (typeof trait !== "string") continue;
    if (trait === "p_windows") return "windows";
    if (trait === "p_osx" || trait === "p_mac") return "osx";
    if (trait === "p_linux") return "linux";
  }
  const platform = text(value.platform, 32)?.toLowerCase();
  return platform ?? null;
};

/**
 * Picks the upload GNF can run on this system. itch installs are Windows-only in
 * this build, matching the GOG path.
 */
export const selectItchUpload = ({
  uploads,
  platform = process.platform,
}: {
  uploads: unknown[];
  platform?: NodeJS.Platform;
}): ItchUpload => {
  if (platform !== "win32") {
    throw new ItchError(
      "itch/unsupported-platform",
      SENTENCES["itch/unsupported-platform"]
    );
  }
  const candidates = uploads
    .map((raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const upload = raw as Record<string, unknown>;
      const uploadId =
        typeof upload.id === "number" && Number.isSafeInteger(upload.id)
          ? String(upload.id)
          : text(upload.id, 64);
      const fileName = text(upload.filename, 240);
      const size = upload.size;
      const version = uploadVersion(upload);
      if (
        !uploadId ||
        !/^[1-9]\d{0,19}$/.test(uploadId) ||
        !fileName ||
        typeof size !== "number" ||
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        !version
      ) {
        return null;
      }
      const platform = uploadPlatform(upload);
      return {
        uploadId,
        fileName: fileName.replace(/[\\/:*?"<>|]/g, "-"),
        sizeBytes: size,
        version,
        platform,
      };
    })
    .filter((entry): entry is ItchUpload => Boolean(entry));

  if (candidates.length === 0) {
    throw new ItchError("itch/no-upload", SENTENCES["itch/no-upload"]);
  }
  const windows = candidates.filter(
    (entry) => entry.platform === null || entry.platform === "windows"
  );
  const pool = windows.length > 0 ? windows : candidates;
  pool.sort((left, right) => right.version.localeCompare(left.version));
  return pool[0]!;
};

export interface ItchResolvedUpload extends ItchUpload {
  objectId: string;
  title: string;
  downloadUrl: string;
}

const signedItchUrl = (raw: unknown): string | null => {
  const value = text(raw, 4_096);
  if (!value) return null;
  try {
    const url = new URL(value.startsWith("//") ? `https:${value}` : value);
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "http:" && isItchFixtureMode()) return url.toString();
    return null;
  } catch {
    return null;
  }
};

/** `GET /games/{id}/uploads` then `GET /uploads/{id}/download`. */
export const resolveItchUpload = async ({
  gameId,
  title,
  apiKey,
  fetchJson,
  endpoints,
  platform = process.platform,
}: {
  gameId: string;
  title?: string;
  apiKey: string;
  fetchJson: ItchFetchJson;
  endpoints: ItchEndpoints;
  platform?: NodeJS.Platform;
}): Promise<ItchResolvedUpload> => {
  if (!/^[1-9]\d{0,19}$/.test(gameId)) {
    throw new ItchError("itch/not-owned", SENTENCES["itch/not-owned"]);
  }
  const uploadsPayload = await readJson(
    fetchJson,
    `${endpoints.api}/games/${gameId}/uploads`,
    { headers: authHeaders(apiKey) }
  );
  const uploads = Array.isArray(uploadsPayload.uploads)
    ? uploadsPayload.uploads
    : [];
  const upload = selectItchUpload({ uploads, platform });
  const download = await readJson(
    fetchJson,
    `${endpoints.api}/uploads/${upload.uploadId}/download`,
    { headers: authHeaders(apiKey) }
  );
  const downloadUrl = signedItchUrl(download.url);
  if (!downloadUrl) {
    throw new ItchError("itch/bad-response", SENTENCES["itch/bad-response"]);
  }
  return {
    ...upload,
    objectId: gameId,
    title: title ?? `itch.io game ${gameId}`,
    downloadUrl,
  };
};
