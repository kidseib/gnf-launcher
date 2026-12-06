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
/** GOG only accepts its own registered redirect; a variant opens a white page. */
export const GOG_CLIENT_REDIRECT = "https://embed.gog.com/on_login_success";
export const GOG_AUTH_WINDOW_TIMEOUT_MS = 10 * 60 * 1000;
/** Books answer with a very long code; refuse anything absurd first. */
export const GOG_MAX_AUTH_CODE_LENGTH = 4_096;

const isFixtureBase = (base: string) =>
  /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(base.trim());

export type GogCallbackAction =
  | { kind: "exchange"; code: string }
  | { kind: "error"; message: string }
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

/**
 * The redirect_uri GOG must answer with. Production keeps the exact URI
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
  redirectUri: string
) => {
  const params = new URLSearchParams({
    client_id: GOG_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    layout: "galaxy",
  });
  return `${endpoints.auth}/auth?${params.toString()}`;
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

  const code = url.searchParams.get("code")?.trim();
  if (!code || code.length > GOG_MAX_AUTH_CODE_LENGTH) return null;
  return code;
};

/**
 * Turns the page GOG sends the user back to into one of three outcomes, with
 * GOG's own wording when it reports a problem (`error=access_denied` and the
 * like), so the card can say what actually happened.
 */
export const resolveGogCallbackAction = (
  href: string,
  callbackUrl: string | null = null
): GogCallbackAction | null => {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  const code = parseGogCallbackCode(href, callbackUrl);
  if (code) return { kind: "exchange", code };

  const isLoopbackReturn = isLocalCallbackUrl(href, callbackUrl);
  const isGogSuccessPage =
    url.hostname === "embed.gog.com" &&
    url.pathname.startsWith("/on_login_success");
  if (!isLoopbackReturn && !isGogSuccessPage) return null;

  const error = url.searchParams.get("error")?.trim();
  if (error) {
    return {
      kind: "error",
      message:
        error === "access_denied"
          ? "GOG sign-in was cancelled."
          : `GOG sign-in did not complete (${error}).`,
    };
  }

  // The success page loaded without a code: GOG never delivered one, so the
  // user is told to try again instead of being left on a blank page.
  return {
    kind: "error",
    message:
      "GOG finished signing in but did not send an authorization code. Start the sign-in again.",
  };
};
