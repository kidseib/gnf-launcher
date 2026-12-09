/**
 * GOG account and download resolution.
 *
 * Everything here is pure: the caller passes a `fetchJson` implementation, so
 * the whole flow can be exercised offline against a fixture server. Tokens are
 * only ever passed through; nothing in this module logs or persists them.
 */

export const GOG_CLIENT_ID = "46899977096215655";
export const GOG_CLIENT_SECRET =
  "9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9";
export const GOG_REDIRECT_URI =
  "https://embed.gog.com/on_login_success?origin=client";

export interface GogEndpoints {
  auth: string;
  embed: string;
  api: string;
  library: string;
  users: string;
}

const PRODUCTION_ENDPOINTS: GogEndpoints = {
  auth: "https://auth.gog.com",
  embed: "https://embed.gog.com",
  api: "https://api.gog.com",
  library: "https://galaxy-library.gog.com",
  users: "https://users.gog.com",
};

/**
 * Test seam: a fixture server can stand in for every GOG origin at once. It is
 * read from the environment and never surfaced in the UI, so a normal launch
 * always talks to the real GOG services.
 */
export const resolveGogEndpoints = (
  env: Record<string, string | undefined> = process.env
): GogEndpoints => {
  const override = env.GNF_GOG_FIXTURE_BASE?.trim();
  if (!override) return { ...PRODUCTION_ENDPOINTS };
  const base = override.replace(/\/+$/, "");
  return { auth: base, embed: base, api: base, library: base, users: base };
};

export const isGogFixtureMode = (
  env: Record<string, string | undefined> = process.env
) => Boolean(env.GNF_GOG_FIXTURE_BASE?.trim());

export type GogErrorCode =
  | "gog/not-signed-in"
  | "gog/session-expired"
  | "gog/offline"
  | "gog/rate-limited"
  | "gog/bad-code"
  | "gog/bad-response"
  | "gog/no-installer"
  | "gog/checksum-missing"
  | "gog/checksum-mismatch"
  | "gog/no-executable"
  | "gog/already-installed"
  | "gog/unsupported-platform"
  | "gog/disk-error"
  | "gog/managed-folder"
  | "gog/unknown";

export class GogError extends Error {
  readonly code: GogErrorCode;

  constructor(code: GogErrorCode, message: string) {
    super(message);
    this.name = "GogError";
    this.code = code;
  }
}

const SENTENCES: Record<GogErrorCode, string> = {
  "gog/not-signed-in":
    "Connect your GOG account in Settings → Integrations before using your GOG library.",
  "gog/session-expired":
    "Your GOG session has expired. Connect GOG again in Settings → Integrations, then retry.",
  "gog/offline":
    "GOG could not be reached. Check your connection and try again.",
  "gog/rate-limited":
    "GOG is limiting requests right now. Wait a minute and try again.",
  "gog/bad-code":
    "That GOG sign-in code was not accepted or has already been used. Start the sign-in again to get a fresh one.",
  "gog/bad-response":
    "GOG returned a response GNF could not read. Try again later.",
  "gog/no-installer":
    "GOG does not offer a downloadable build of this game for this system.",
  "gog/checksum-missing":
    "GOG published no checksum for this build, so GNF refused to install it. Nothing was changed.",
  "gog/checksum-mismatch":
    "The downloaded build did not match GOG's checksum. Nothing was installed.",
  "gog/no-executable":
    "The GOG build unpacked, but GNF found no game executable inside it.",
  "gog/already-installed": "This GOG game is already installed.",
  "gog/unsupported-platform":
    "GOG installs are only supported on Windows in this build of GNF.",
  "gog/disk-error":
    "GNF could not write the GOG install. Check the target folder's permissions and free space.",
  "gog/managed-folder":
    "GOG games can only be installed into GNF's managed GOG folder. Nothing was changed.",
  "gog/unknown": "The GOG operation failed. Try again.",
};

export const describeGogErrorCode = (code: GogErrorCode) => SENTENCES[code];

/** Never returns a token in a message, whatever the failure was. */
export const describeGogError = (error: unknown): string => {
  if (error instanceof GogError) return error.message;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "EACCES" || code === "EPERM" || code === "ENOSPC") {
    return SENTENCES["gog/disk-error"];
  }
  if (code === "ENOTFOUND" || code === "ECONNRESET" || code === "ETIMEDOUT") {
    return SENTENCES["gog/offline"];
  }
  const message = error instanceof Error ? error.message : "";
  if (/^gog\//.test(message)) {
    return SENTENCES[message as GogErrorCode] ?? SENTENCES["gog/unknown"];
  }
  // Errors that already read as a sentence (from the provider or the session
  // check) are passed through instead of flattened into a generic failure.
  if (
    /^(GOG|GNF|Connect your|Your GOG|The downloaded|The GOG|This GOG|That GOG)\b[^:]*\.$/.test(
      message
    )
  ) {
    return message;
  }
  return SENTENCES["gog/unknown"];
};

export interface GogHttpResponse {
  status: number;
  body: string;
}

export type GogFetchJson = (
  url: string,
  init?: { method?: "GET" | "POST"; headers?: Record<string, string> }
) => Promise<GogHttpResponse>;

const classifyStatus = (status: number): GogError => {
  if (status === 401 || status === 403) {
    return new GogError(
      "gog/session-expired",
      SENTENCES["gog/session-expired"]
    );
  }
  if (status === 429) {
    return new GogError("gog/rate-limited", SENTENCES["gog/rate-limited"]);
  }
  if (status >= 500) {
    return new GogError("gog/offline", SENTENCES["gog/offline"]);
  }
  return new GogError("gog/bad-response", SENTENCES["gog/bad-response"]);
};

const readJson = async (
  fetchJson: GogFetchJson,
  url: string,
  init?: { method?: "GET" | "POST"; headers?: Record<string, string> }
): Promise<Record<string, unknown>> => {
  let response: GogHttpResponse;
  try {
    response = await fetchJson(url, init);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (
      code === "ENOTFOUND" ||
      code === "ECONNRESET" ||
      code === "ETIMEDOUT" ||
      code === "EAI_AGAIN"
    ) {
      throw new GogError("gog/offline", SENTENCES["gog/offline"]);
    }
    throw new GogError("gog/offline", SENTENCES["gog/offline"]);
  }
  if (response.status < 200 || response.status >= 300) {
    // Keep the HTTP status so a caller can tell invalid_grant (400) from a
    // missing route or a GOG outage instead of treating them the same.
    throw Object.assign(classifyStatus(response.status), {
      status: response.status,
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    throw new GogError("gog/bad-response", SENTENCES["gog/bad-response"]);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new GogError("gog/bad-response", SENTENCES["gog/bad-response"]);
  }
  return parsed as Record<string, unknown>;
};

const text = (value: unknown, max = 512): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
};

/** GOG sign-in opens in the browser and shows a code the user pastes back. */
export const buildGogAuthUrl = (endpoints: GogEndpoints) => {
  const params = new URLSearchParams({
    client_id: GOG_CLIENT_ID,
    redirect_uri: GOG_REDIRECT_URI,
    response_type: "code",
    layout: "client2",
  });
  return `${endpoints.auth}/auth?${params.toString()}`;
};

/**
 * Accepts a bare code, a whole `?code=…` URL, or the JSON the GOG page can show.
 * Anything else is refused instead of being sent to the token endpoint.
 */
export const parseGogCode = (raw: string): string => {
  const value = raw.trim().replace(/^["']|["']$/g, "");
  if (!value) {
    throw new GogError("gog/bad-code", SENTENCES["gog/bad-code"]);
  }
  if (value.length <= 2_048) {
    try {
      const url = new URL(value);
      const fromQuery = url.searchParams.get("code");
      if (fromQuery) return parseGogCode(fromQuery);
    } catch {
      // Not a URL; treat it as a bare code.
    }
  }
  if (value.startsWith("{") && value.length <= 8_192) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const code =
          text((parsed as Record<string, unknown>).code, 2_048) ??
          text((parsed as Record<string, unknown>).authorization_code, 2_048);
        if (code) return parseGogCode(code);
      }
    } catch {
      // Fall through to the plain-code check.
    }
  }
  if (!/^[A-Za-z0-9._~+/=-]{8,2048}$/.test(value)) {
    throw new GogError("gog/bad-code", SENTENCES["gog/bad-code"]);
  }
  return value;
};

export interface GogTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  userId: string | null;
}

const gogUserId = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value)
    ? value
    : null;
};

const bearer = (accessToken: string) => ({
  accept: "application/json",
  Authorization: `Bearer ${accessToken}`,
});

const toTokens = (
  payload: Record<string, unknown>,
  fallbackRefresh?: string | null
): GogTokens => {
  const accessToken = text(payload.access_token, 8_192);
  if (!accessToken) {
    throw new GogError("gog/bad-code", SENTENCES["gog/bad-code"]);
  }
  const expiresIn =
    typeof payload.expires_in === "number" &&
    Number.isFinite(payload.expires_in)
      ? payload.expires_in
      : null;
  const userId =
    gogUserId(payload.user_id) ??
    gogUserId((payload as { user?: { id?: unknown } }).user?.id);
  return {
    accessToken,
    refreshToken: text(payload.refresh_token, 8_192) ?? fallbackRefresh ?? null,
    expiresAt:
      expiresIn === null
        ? null
        : new Date(Date.now() + expiresIn * 1_000).toISOString(),
    userId,
  };
};

export const exchangeGogCode = async ({
  code,
  fetchJson,
  endpoints,
}: {
  code: string;
  fetchJson: GogFetchJson;
  endpoints: GogEndpoints;
}): Promise<GogTokens> => {
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code: parseGogCode(code),
    redirect_uri: GOG_REDIRECT_URI,
    client_id: GOG_CLIENT_ID,
    client_secret: GOG_CLIENT_SECRET,
  });
  let payload: Record<string, unknown>;
  try {
    payload = await readJson(
      fetchJson,
      `${endpoints.auth}/token?${params.toString()}`,
      { headers: { accept: "application/json" } }
    );
  } catch (error) {
    // GOG answers a used or expired authorization code with 400 invalid_grant.
    // That is a retry, not an unreadable response: the user must be told to
    // start the sign-in again rather than shown a generic error.
    const status = (error as { status?: unknown } | null)?.status;
    if (status === 400 || status === 401) {
      throw new GogError("gog/bad-code", SENTENCES["gog/bad-code"]);
    }
    if (error instanceof GogError && error.code === "gog/bad-response") {
      throw new GogError(
        "gog/bad-response",
        "GOG returned an unreadable token exchange response. Start sign-in again."
      );
    }
    throw error;
  }
  return toTokens(payload);
};

export const refreshGogTokens = async ({
  refreshToken,
  fetchJson,
  endpoints,
}: {
  refreshToken: string;
  fetchJson: GogFetchJson;
  endpoints: GogEndpoints;
}): Promise<GogTokens> => {
  const params = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: GOG_CLIENT_ID,
    client_secret: GOG_CLIENT_SECRET,
  });
  let payload: Record<string, unknown>;
  try {
    payload = await readJson(
      fetchJson,
      `${endpoints.auth}/token?${params.toString()}`,
      { headers: { accept: "application/json" } }
    );
  } catch (error) {
    // GOG answers an invalid or revoked refresh token with 400 invalid_grant,
    // not 401. Only that class of answer means the session is gone; a network
    // or server failure must keep the stored credentials for a retry.
    const status = (error as { status?: unknown } | null)?.status;
    if (
      error instanceof GogError &&
      (error.code === "gog/session-expired" ||
        (error.code === "gog/bad-response" && status === 400))
    ) {
      throw new GogError(
        "gog/session-expired",
        SENTENCES["gog/session-expired"]
      );
    }
    throw error;
  }
  return toTokens(payload, refreshToken);
};

export interface GogAccount {
  userId: string | null;
  username: string;
}

/** The Galaxy token is not an embed website cookie. GOG's users service
 * accepts the OAuth Bearer token and the user_id returned by token exchange. */
export const fetchGogAccount = async ({
  accessToken,
  userId,
  fetchJson,
  endpoints,
}: {
  accessToken: string;
  userId: string | null;
  fetchJson: GogFetchJson;
  endpoints: GogEndpoints;
}): Promise<GogAccount> => {
  const id = gogUserId(userId);
  if (!id) {
    throw new GogError(
      "gog/bad-response",
      "GOG sign-in did not return an account identifier. Start sign-in again."
    );
  }
  try {
    const payload = await readJson(
      fetchJson,
      `${endpoints.users}/users/${encodeURIComponent(id)}`,
      { headers: bearer(accessToken) }
    );
    const returnedId = gogUserId(payload.id);
    const username = text(payload.username, 128) ?? text(payload.name, 128);
    if (!username || (returnedId !== null && returnedId !== id)) {
      throw new GogError(
        "gog/bad-response",
        "GOG returned an unreadable account profile response. Try connecting again."
      );
    }
    return { username, userId: id };
  } catch (error) {
    if (error instanceof GogError && error.code === "gog/bad-response") {
      throw new GogError(
        "gog/bad-response",
        "GOG returned an unreadable account profile response. Try connecting again."
      );
    }
    throw error;
  }
};

export interface GogOwnedGame {
  objectId: string;
  title: string;
  coverImageUrl: string | null;
  iconUrl: string | null;
  installed: boolean;
  executablePath: string | null;
  installFolder: string | null;
  providerVersion: string | null;
}

const numericId = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }
  if (typeof value === "string" && /^[1-9]\d{0,19}$/.test(value)) return value;
  return null;
};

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

const image = (value: unknown): string | null =>
  httpsUrl(value) ??
  httpsUrl((value as { url?: unknown } | null)?.url) ??
  httpsUrl((value as { url_format?: unknown } | null)?.url_format);

const GOG_LIBRARY_PAGE = 200;
const GOG_LIBRARY_MAX_PAGES = 60;
const GOG_METADATA_CONCURRENCY = 8;

const ownedProduct = (
  objectId: string,
  product: Record<string, unknown>
): GogOwnedGame | null => {
  const title = text(product.title, 500);
  if (!title) return null;
  const images =
    product.images && typeof product.images === "object"
      ? (product.images as Record<string, unknown>)
      : {};
  return {
    objectId,
    title,
    coverImageUrl:
      image(images.cover) ??
      image(images.logo2x) ??
      image(images.logo) ??
      image(images.background),
    iconUrl:
      image(images.icon2x) ?? image(images.icon) ?? image(images.sidebarIcon),
    installed: false,
    executablePath: null,
    installFolder: null,
    providerVersion: null,
  };
};

/**
 * Galaxy's releases endpoint returns ownership IDs, not product metadata.
 * Resolve owned GOG IDs through the product API in bounded parallel batches.
 * Never import linked external-platform products or explicitly unowned entries.
 */
export const fetchGogOwnedGames = async ({
  accessToken,
  userId,
  fetchJson,
  endpoints,
  onPage,
}: {
  accessToken: string;
  userId: string;
  fetchJson: GogFetchJson;
  endpoints: GogEndpoints;
  onPage?: (processed: number, total: number | null) => void;
}): Promise<GogOwnedGame[]> => {
  const games = new Map<string, GogOwnedGame>();
  const ids = new Set<string>();
  let cursor: string | null = null;
  const seen = new Set<string>();
  const headers = bearer(accessToken);

  for (let page = 0; page < GOG_LIBRARY_MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ limit: String(GOG_LIBRARY_PAGE) });
    if (cursor) params.set("page_token", cursor);
    const payload = await readJson(
      fetchJson,
      `${endpoints.library}/users/${encodeURIComponent(userId)}/releases?${params.toString()}`,
      { headers }
    );
    if (!Array.isArray(payload.items)) {
      throw new GogError(
        "gog/bad-response",
        "GOG returned an unreadable owned library response. Try syncing again."
      );
    }
    for (const raw of payload.items) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const entry = raw as Record<string, unknown>;
      if (typeof entry.platform_id === "string" && entry.platform_id !== "gog")
        continue;
      if (entry.owned === false) continue;
      if (entry.platform_id === "gog") {
        // The real Galaxy schema requires explicit ownership.
        const id = entry.owned === true ? numericId(entry.external_id) : null;
        if (id) ids.add(id);
        continue;
      }
      // Compatibility with older full-product feeds (and packaged fixtures).
      const product =
        entry.product && typeof entry.product === "object"
          ? (entry.product as Record<string, unknown>)
          : entry;
      const objectId = numericId(product.id) ?? numericId(entry.product_id);
      if (!objectId || games.has(objectId)) continue;
      const game = ownedProduct(objectId, product);
      if (game) games.set(objectId, game);
    }
    onPage?.(games.size + ids.size, null);
    const next = text(payload.next_page_token, 512);
    if (!next) break;
    if (seen.has(next) || page + 1 === GOG_LIBRARY_MAX_PAGES) {
      throw new GogError(
        "gog/bad-response",
        "GOG did not return a complete owned library. Try syncing again."
      );
    }
    seen.add(next);
    cursor = next;
  }

  const missing = [...ids].filter((id) => !games.has(id));
  for (
    let offset = 0;
    offset < missing.length;
    offset += GOG_METADATA_CONCURRENCY
  ) {
    const batch = missing.slice(offset, offset + GOG_METADATA_CONCURRENCY);
    const resolved = await Promise.all(
      batch.map(async (id) => {
        try {
          const product = await readJson(
            fetchJson,
            `${endpoints.api}/products/${id}`,
            { headers }
          );
          const game = ownedProduct(id, product);
          if (game === null) {
            throw new GogError(
              "gog/bad-response",
              "GOG returned unreadable game metadata. Try syncing again."
            );
          }
          return game;
        } catch (error) {
          // GOG's database also contains delisted products with no public
          // metadata. Skip these, never invent a title or a usable install.
          if ((error as { status?: unknown } | null)?.status === 404)
            return null;
          throw error;
        }
      })
    );
    for (const game of resolved) if (game) games.set(game.objectId, game);
    onPage?.(games.size, ids.size);
  }

  return [...games.values()].sort((left, right) =>
    left.title.localeCompare(right.title)
  );
};

export interface GogInstallerAsset {
  fileName: string;
  sizeBytes: number;
  version: string | null;
  sha256: string | null;
  downloadUrl: string;
}

/**
 * Only Windows builds are installed by GNF today: the other GOG payloads are
 * shell/AppImage installers that would need their own extraction rules, so the
 * card says so instead of half-installing them.
 */
const platformToGogOs = (platform: NodeJS.Platform): string | null =>
  platform === "win32" ? "windows" : null;

const installerOs = (value: unknown): string | null => {
  const raw = text(value, 16)?.toLowerCase() ?? null;
  if (!raw) return null;
  if (raw === "windows" || raw === "win") return "windows";
  if (raw === "osx" || raw === "mac" || raw === "macos") return "osx";
  if (raw === "linux") return "linux";
  return raw;
};

const fileNameFromUrl = (raw: string): string | null => {
  try {
    const url = new URL(raw);
    const last = url.pathname.split("/").filter(Boolean).pop();
    if (!last) return null;
    const decoded = decodeURIComponent(last).replace(/[\\/:*?"<>|]/g, "-");
    return decoded.length > 0 && decoded.length <= 200 ? decoded : null;
  } catch {
    return null;
  }
};

/**
 * Picks the one installer GNF can run: the newest release for this system,
 * preferring English. A build without a published SHA-256 is refused by the
 * caller rather than installed unverified.
 */
export const selectGogInstaller = ({
  product,
  platform = process.platform,
}: {
  product: Record<string, unknown>;
  platform?: NodeJS.Platform;
}): GogInstallerAsset => {
  const os = platformToGogOs(platform);
  if (!os) {
    throw new GogError(
      "gog/unsupported-platform",
      SENTENCES["gog/unsupported-platform"]
    );
  }
  const downloads =
    product.downloads && typeof product.downloads === "object"
      ? (product.downloads as Record<string, unknown>)
      : {};
  const installers = Array.isArray(downloads.installers)
    ? (downloads.installers as unknown[])
    : [];

  const candidates = installers
    .map((raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      const installer = raw as Record<string, unknown>;
      if (installerOs(installer.os) !== os) return null;
      const files = Array.isArray(installer.files)
        ? (installer.files as unknown[])
        : [];
      const file = files
        .map((entry) =>
          entry && typeof entry === "object" && !Array.isArray(entry)
            ? (entry as Record<string, unknown>)
            : null
        )
        .find((entry) => entry && text(entry.downlink, 4_096));
      if (!file) return null;
      const downlink = text(file.downlink, 4_096);
      if (!downlink) return null;
      const language =
        text(installer.language, 16)?.toLowerCase() ??
        text(file.language, 16)?.toLowerCase() ??
        "";
      return {
        installer,
        file,
        downlink,
        language,
        version:
          text(installer.version, 64) ??
          text(file.version, 64) ??
          text(product.version, 64),
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  if (candidates.length === 0) {
    throw new GogError("gog/no-installer", SENTENCES["gog/no-installer"]);
  }

  const english = candidates.filter((entry) => entry.language.startsWith("en"));
  const pool = english.length > 0 ? english : candidates;
  const chosen = pool[0]!;
  const downloadUrl = chosen.downlink.startsWith("//")
    ? `https:${chosen.downlink}`
    : chosen.downlink;
  const fileName =
    fileNameFromUrl(downloadUrl) ??
    `gog-${numericId(product.id) ?? "installer"}.exe`;
  const size =
    typeof chosen.file.size === "number" &&
    Number.isSafeInteger(chosen.file.size) &&
    chosen.file.size > 0
      ? chosen.file.size
      : null;
  if (size === null) {
    throw new GogError("gog/no-installer", SENTENCES["gog/no-installer"]);
  }
  const sha256Raw =
    text(chosen.file.sha256, 64) ?? text(chosen.file.checksum, 64);

  return {
    fileName,
    sizeBytes: size,
    version: chosen.version,
    sha256:
      sha256Raw && /^[a-f0-9]{64}$/i.test(sha256Raw)
        ? sha256Raw.toLowerCase()
        : null,
    downloadUrl,
  };
};

/**
 * The signed file link is the last hop before a real download. Only HTTPS is
 * accepted, except against a fixture base, which is served over plain HTTP on
 * loopback and is never configured by a normal launch.
 */
const signedGogUrl = (raw: unknown): string | null => {
  const value = text(raw, 2_048);
  if (!value) return null;
  try {
    const url = new URL(value.startsWith("//") ? `https:${value}` : value);
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "http:" && isGogFixtureMode()) return url.toString();
    return null;
  } catch {
    return null;
  }
};

export interface GogResolvedInstaller extends GogInstallerAsset {
  productId: string;
  title: string;
}

/**
 * GOG hands out short-lived signed links: the product metadata points at a
 * `downlink` that must be exchanged for the real file URL.
 */
export const resolveGogInstaller = async ({
  productId,
  platform = process.platform,
  accessToken,
  fetchJson,
  endpoints,
}: {
  productId: string;
  platform?: NodeJS.Platform;
  accessToken: string;
  fetchJson: GogFetchJson;
  endpoints: GogEndpoints;
}): Promise<GogResolvedInstaller> => {
  if (!numericId(productId)) {
    throw new GogError("gog/bad-response", SENTENCES["gog/bad-response"]);
  }
  const params = new URLSearchParams({
    expand: "downloads",
    access_token: accessToken,
  });
  const product = await readJson(
    fetchJson,
    `${endpoints.api}/products/${productId}?${params.toString()}`,
    { headers: { accept: "application/json" } }
  );
  const asset = selectGogInstaller({ product, platform });
  const title = text(product.title, 500) ?? productId;

  const separator = asset.downloadUrl.includes("?") ? "&" : "?";
  const signed = await readJson(
    fetchJson,
    `${asset.downloadUrl}${separator}access_token=${encodeURIComponent(accessToken)}`,
    { headers: { accept: "application/json" } }
  );
  const url = signedGogUrl(signed.downlink) ?? signedGogUrl(signed.url);
  if (!url) {
    throw new GogError("gog/bad-response", SENTENCES["gog/bad-response"]);
  }

  return { ...asset, downloadUrl: url, productId, title };
};
