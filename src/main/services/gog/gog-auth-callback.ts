import crypto from "node:crypto";

import { GOG_CLIENT_ID } from "./gog-api.js";

/**
 * GOG sign-in return handling.
 *
 * GOG redirects to `embed.gog.com/on_login_success?origin=client&code=…` after
 * a successful sign-in. That page has no code-paste box and, opened in the
 * user's browser, it just shows GOG's client-gateway page (a white screen to
 * most people) while GNF waits for a code nobody can see. The sign-in window
 * GNF opens instead watches for that redirect in one loopback page it owns.
 *
 * Everything in this module is pure so the routing can be tested offline: the
 * window wiring in `gog-auth-window.ts` only calls these helpers.
 */

export const GOG_AUTH_CALLBACK_HOST = "127.0.0.1";
/**
 * GOG matches redirect_uri byte for byte against the one registered to the
 * Galaxy client, query string included. Sending the bare path made GOG answer
 * `redirect_uri_mismatch` in a grey window after sign-in; the `?origin=client`
 * suffix is part of the registered value, exactly as Heroic and gogdl send it.
 */
export const GOG_CLIENT_REDIRECT =
  "https://embed.gog.com/on_login_success?origin=client";
export const GOG_AUTH_WINDOW_TIMEOUT_MS = 10 * 60 * 1000;
/** Books answer with a very long code; refuse anything absurd first. */
export const GOG_MAX_AUTH_CODE_LENGTH = 4_096;

const isFixtureBase = (base: string) =>
  /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(base.trim());

export type GogCallbackAction =
  | { kind: "exchange"; code: string }
  | {
      kind: "error";
      message: string;
      /**
       * The window should keep showing GNF's explanation with a Close button
       * instead of vanishing. Used when GOG itself dropped the code: closing
       * silently would look like the app ate the sign-in.
       */
      retryInWindow?: boolean;
    }
  | { kind: "closed" };

const LOOPBACK_PATH = "/gog/return";

export const buildGogCallbackUrl = (port: number) =>
  `http://${GOG_AUTH_CALLBACK_HOST}:${port}${LOOPBACK_PATH}`;

/** The page served at the callback, a few lines so the tab is never blank. */
export const GOG_CALLBACK_PAGE = [
  '<!doctype html><html><head><meta charset="utf-8">',
  "<title>GNF Launcher</title>",
  "<style>body{font:15px/1.5 system-ui;margin:0;display:grid;place-items:center;height:100vh;background:#101014;color:#e8e8ee}</style>",
  "</head><body><p>Returning to GNF Launcher…</p></body></html>",
].join("");

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * The last thing a user ever sees in the sign-in window when GOG did not hand
 * over a usable code. It is GNF's own local page: the window cannot fall
 * through to a blank GOG page, and closing it is explicit.
 */
export const buildGogWindowMessagePage = (message: string) =>
  [
    '<!doctype html><html><head><meta charset="utf-8">',
    "<title>GOG sign-in — GNF Launcher</title>",
    "<style>body{font:15px/1.6 system-ui;margin:0;display:grid;place-items:center;height:100vh;background:#101014;color:#e8e8ee}",
    "main{max-width:460px;padding:28px;text-align:center}h1{font-size:19px;margin:0 0 12px}p{color:#b9b9c6;margin:0 0 20px}",
    "button{font:inherit;padding:9px 18px;border-radius:6px;border:0;background:#e8e8ee;color:#101014;cursor:pointer}</style>",
    "</head><body><main><h1>GOG sign-in did not finish</h1>",
    `<p>${escapeHtml(message)}</p>`,
    '<button type="button" onclick="window.close()">Close</button>',
    "</main></body></html>",
  ].join("");

/**
 * OAuth state for one sign-in attempt. GOG carries it through the auth
 * request; any value that comes back different from this one is refused so a
 * stale or injected return page cannot link the wrong account. A missing state
 * is accepted because GOG's Galaxy client has historically omitted it; the
 * code is still only read from GOG's own return page.
 */
export const createGogAuthState = () =>
  crypto.randomBytes(24).toString("base64url");

/** Adds the per-attempt state to an auth URL without rebuilding it. */
export const withGogAuthState = (authUrl: string, state: string) => {
  const url = new URL(authUrl);
  url.searchParams.set("state", state);
  return url.toString();
};

/**
 * Returns the redirect_uri GOG must answer with. Production keeps the exact URI
 * registered to the Galaxy client; a fixture run uses the local loopback so
 * the whole return path can be exercised without a real GOG account.
 */
export const resolveGogRedirectUri = (endpoints: {
  auth: string;
  callbackUrl: string | null;
}) => {
  if (isFixtureBase(endpoints.auth)) {
    return endpoints.callbackUrl ?? `http://${GOG_AUTH_CALLBACK_HOST}`;
  }
  return GOG_CLIENT_REDIRECT;
};

const isLocalCallbackUrl = (value: string, callbackUrl: string | null) => {
  if (!callbackUrl) return false;
  try {
    const target = new URL(value);
    const expected = new URL(callbackUrl);
    return (
      target.origin === expected.origin && target.pathname === expected.pathname
    );
  } catch {
    return false;
  }
};

/**
 * Kept beside `buildGogAuthUrl` in spirit: the same URL, with the redirect the
 * callback window needs. `layout=galaxy` matches Heroic and gogdl.
 */
export const buildGogAuthUrlWithRedirect = (
  endpoints: { auth: string },
  redirectUri: string,
  state?: string
) => {
  const params = new URLSearchParams({
    client_id: GOG_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    layout: "galaxy",
  });
  if (state) params.set("state", state);
  return `${endpoints.auth}/auth?${params.toString()}`;
};

/** GOG has used both the query string and, rarely, the fragment. */
const readParam = (url: URL, name: string): string | null => {
  const fromQuery = url.searchParams.get(name);
  if (fromQuery) return fromQuery;
  const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
  if (!hash) return null;
  const fromHash = new URLSearchParams(hash).get(name);
  return fromHash || null;
};

const isGogReturnPage = (url: URL) =>
  url.hostname === "embed.gog.com" &&
  url.pathname.startsWith("/on_login_success");

export const parseGogCallbackState = (href: string): string | null => {
  try {
    return readParam(new URL(href), "state")?.trim().slice(0, 512) || null;
  } catch {
    return null;
  }
};

/**
 * Reads the authorization code from a URL GOG sent us. Only GOG's own domains
 * (or the loopback callback in a fixture run) may supply a code, so a page the
 * webview navigates to cannot inject one.
 */
export const parseGogCallbackCode = (
  href: string,
  callbackUrl: string | null = null
): string | null => {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  // Only the page GOG sends the user back to carries the code. Reading it
  // from any gog.com URL would let an unrelated GOG page supply one.
  const hostAllowed =
    url.hostname === "embed.gog.com" || isLocalCallbackUrl(href, callbackUrl);
  if (!hostAllowed) return null;

  const code = readParam(url, "code")?.trim();
  if (!code || code.length > GOG_MAX_AUTH_CODE_LENGTH) return null;
  return code;
};

const SECRET_PARAMS = new Set([
  "access_token",
  "authorization_code",
  "code",
  "id_token",
  "login_token",
  "refresh_token",
  "state",
  "token",
]);

/**
 * Anything that leaves the main process (a log line, an IPC error) goes
 * through this: a code or token must never be recoverable from it.
 */
export const redactGogSecrets = (value: string): string => {
  let redacted = value;
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) {
      if (SECRET_PARAMS.has(key.toLowerCase())) {
        url.searchParams.set(key, "[redacted]");
      }
    }
    const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
    if (hash) {
      const params = new URLSearchParams(hash);
      let changed = false;
      for (const key of [...params.keys()]) {
        if (SECRET_PARAMS.has(key.toLowerCase())) {
          params.set(key, "[redacted]");
          changed = true;
        }
      }
      if (changed) url.hash = params.toString();
    }
    redacted = url.toString();
  } catch {
    // Not a URL; the textual pass below still removes obvious secrets.
  }
  redacted = redacted.replace(
    /((?:code|login_token|access_token|refresh_token|id_token|state|token|authorization_code)=)[^&#\s"'<>]+/gi,
    "$1[redacted]"
  );
  redacted = redacted.replace(
    /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
    "$1[redacted]"
  );
  return redacted.length > 512 ? `${redacted.slice(0, 509)}...` : redacted;
};

const describeGogRelayedError = (error: string, url: URL): string => {
  if (error === "access_denied") return "GOG sign-in was cancelled.";
  if (error === "redirect_uri_mismatch") {
    return "GOG rejected the return address GNF sends (redirect_uri_mismatch). Update GNF Launcher, then start the sign-in again.";
  }
  const detail = url.searchParams.get("error_description")?.trim();
  const safeError = redactGogSecrets(error).slice(0, 200);
  const safeDetail = detail ? redactGogSecrets(detail).slice(0, 300) : null;
  return safeDetail
    ? `GOG sign-in did not complete (${safeError}: ${safeDetail}).`
    : `GOG sign-in did not complete (${safeError}).`;
};

/**
 * Turns the page GOG sends the user back to into one of three outcomes, with
 * GOG's own wording when it reports a problem (`error=access_denied` and the
 * like), so the card can say what actually happened.
 */
export const resolveGogCallbackAction = (
  href: string,
  callbackUrl: string | null = null,
  expectedState: string | null = null
): GogCallbackAction | null => {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  const isLoopbackReturn = isLocalCallbackUrl(href, callbackUrl);
  const isGogSuccessPage = isGogReturnPage(url);
  if (!isLoopbackReturn && !isGogSuccessPage) {
    // GOG reports a refused grant (most often a redirect_uri it does not
    // recognise) on its own return page. Other GOG pages are not a return.
    if (!(url.hostname === "embed.gog.com" && url.searchParams.has("error"))) {
      return null;
    }
  }

  const suppliedState = parseGogCallbackState(href);
  if (expectedState && suppliedState && suppliedState !== expectedState) {
    return {
      kind: "error",
      message:
        "GOG returned a sign-in response from a different attempt. Close this window and start the sign-in again.",
      retryInWindow: true,
    };
  }

  // GOG reports a refused grant (most often a redirect_uri it does not
  // recognise) by loading its own page with error=… . Checked before the code
  // so the page can be rendered instead of showing nothing.
  const relayedError = url.searchParams.get("error")?.trim();
  if (relayedError) {
    return {
      kind: "error",
      message: describeGogRelayedError(relayedError, url),
    };
  }

  const code = parseGogCallbackCode(href, callbackUrl);
  if (code) return { kind: "exchange", code };

  // The success page loaded without a code: GOG never delivered one, so the
  // user is told to try again instead of being left on a blank page. The
  // sign-in window keeps this message on screen with a Close button.
  return {
    kind: "error",
    message:
      "GOG finished signing in but did not send an authorization code to GNF. Close this window and start the sign-in again.",
    retryInWindow: true,
  };
};
