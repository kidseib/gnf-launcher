import http from "node:http";
import { BrowserWindow } from "electron";

import { logger } from "../logger";
import { WindowManager } from "../window-manager";
import {
  GOG_AUTH_CALLBACK_HOST,
  GOG_AUTH_WINDOW_TIMEOUT_MS,
  GOG_CALLBACK_PAGE,
  buildGogCallbackUrl,
  parseGogCallbackCode,
  resolveGogCallbackAction,
} from "./gog-auth-callback.js";

type GogAuthWindowDeps = {
  authUrl: string;
  /** Exchanges the code in the main process only; tokens never reach a window. */
  complete: (code: string) => Promise<unknown>;
  notifyConnected: () => void;
  notifyError: (message: string) => void;
};

let activeWindow: BrowserWindow | null = null;
let activeServer: http.Server | null = null;

const closeActive = () => {
  const server = activeServer;
  const window = activeWindow;
  activeServer = null;
  activeWindow = null;
  if (server) {
    server.close();
    server.closeAllConnections?.();
  }
  if (window && !window.isDestroyed()) window.destroy();
};

const listen = (server: http.Server) =>
  new Promise<number>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(0, GOG_AUTH_CALLBACK_HOST, () => {
      server.off("error", onError);
      const address = server.address();
      if (address && typeof address === "object") resolve(address.port);
      else reject(new Error("gog/callback-port-unavailable"));
    });
  });

/**
 * Opens GOG's sign-in page in a window GNF controls and finishes the exchange
 * itself.
 *
 * In a plain browser GOG redirects to `embed.gog.com/on_login_success`, a page
 * that never shows the authorization code: the user is left on a white screen
 * and GNF waits forever. Here every navigation is inspected, and when GOG sends
 * the user back with a code the window closes, GNF comes back to the front and
 * the code is exchanged in the main process. Closing the window cancels.
 */
export const openGogSignInWindow = async ({
  authUrl,
  complete,
  notifyConnected,
  notifyError,
}: GogAuthWindowDeps) => {
  closeActive();

  const parent = WindowManager.mainWindow;
  const window = new BrowserWindow({
    width: 640,
    height: 820,
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    modal: Boolean(parent && !parent.isDestroyed()),
    show: false,
    autoHideMenuBar: true,
    title: "GOG sign-in — GNF Launcher",
    webPreferences: {
      // A disposable partition keeps GOG cookies out of the launcher profile.
      partition: `gog-auth-${Date.now()}`,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  activeWindow = window;
  window.removeMenu();

  let settled = false;
  let exchangeTimer: NodeJS.Timeout | null = null;

  const focusLauncher = () => {
    const main = WindowManager.mainWindow;
    if (!main || main.isDestroyed()) return;
    main.show();
    main.focus();
  };

  /** Runs once: closes the window and listener, then tells the launcher. */
  const settle = (outcome: () => void) => {
    if (settled) return;
    settled = true;
    if (exchangeTimer) clearTimeout(exchangeTimer);
    exchangeTimer = null;
    closeActive();
    focusLauncher();
    outcome();
  };

  const fail = (message: string) => {
    logger.warn("[gog] sign-in did not complete");
    settle(() => notifyError(message));
  };

  const exchange = async (code: string) => {
    try {
      await complete(code);
      settle(() => notifyConnected());
    } catch (error) {
      logger.warn("[gog] code exchange failed");
      // The exchange is in flight, so `settle` closes the window once it is
      // done and reports the retryable message the card shows.
      if (!settled) {
        settled = true;
        if (exchangeTimer) clearTimeout(exchangeTimer);
        exchangeTimer = null;
        closeActive();
        focusLauncher();
        notifyError(
          error instanceof Error && error.message
            ? error.message
            : "GOG accepted the sign-in but GNF could not finish linking. Sign in again."
        );
      }
    }
  };

  const finish = (code: string) => {
    if (settled) return;
    void exchange(code);
  };

  const server = http.createServer((request, response) => {
    const requestUrl = new URL(
      request.url ?? "/",
      `http://${GOG_AUTH_CALLBACK_HOST}`
    );
    // Fixture runs forward GOG's redirect here; a blocked navigation from the
    // sign-in page is forwarded the same way through `handleNavigation`.
    const forwarded =
      requestUrl.searchParams.get("redirect") ??
      requestUrl.searchParams.get("url");
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(GOG_CALLBACK_PAGE);
    if (!forwarded) return;

    try {
      const action = resolveGogCallbackAction(forwarded, callbackUrl);
      if (action?.kind === "exchange") finish(action.code);
      else if (action?.kind === "error") fail(action.message);
    } catch {
      // A malformed forwarding URL is not a GOG return.
    }
  });

  let callbackUrl: string;
  try {
    const port = await listen(server);
    callbackUrl = buildGogCallbackUrl(port);
  } catch (error) {
    logger.warn("[gog] sign-in callback listener unavailable");
    if (!window.isDestroyed()) window.destroy();
    throw error;
  }
  activeServer = server;

  const handleNavigation = (href: string) => {
    if (settled) return;
    const action = resolveGogCallbackAction(href, callbackUrl);
    if (!action) return;
    if (action.kind === "exchange") finish(action.code);
    else if (action.kind === "error") fail(action.message);
  };

  const intercept = (
    navigationEvent: { preventDefault: () => void },
    url: string
  ) => {
    try {
      const target = new URL(url);
      const isReturnPage =
        target.hostname === "embed.gog.com" &&
        target.pathname.startsWith("/on_login_success");
      // Never render GOG's code-less success page: that is the white screen.
      // An error page is kept so the user can read GOG's own message; it is
      // still reported through `handleNavigation`.
      if (isReturnPage && !target.searchParams.has("error")) {
        navigationEvent.preventDefault();
      }
    } catch {
      // A non-URL navigation carries no code.
    }
    handleNavigation(url);
  };

  window.webContents.on("will-navigate", (navigationEvent, url) =>
    intercept(navigationEvent, url)
  );
  window.webContents.on("will-redirect", (navigationEvent, url) =>
    intercept(navigationEvent, url)
  );
  window.webContents.on("did-navigate", (_event, url) => handleNavigation(url));

  window.webContents.on(
    "did-fail-load",
    (_event, errorCode, description, url, isMainFrame) => {
      // ERR_ABORTED is the success-page navigation cancelled above.
      if (!isMainFrame || errorCode === -3 || settled) return;
      logger.warn(`[gog] sign-in page load failed (${errorCode}) ${url}`);
      fail(
        description
          ? `GOG's sign-in page could not be loaded (${description}). Check the connection and try again.`
          : "GOG's sign-in page could not be loaded. Check the connection and try again."
      );
    }
  );

  window.webContents.setWindowOpenHandler(({ url }) => {
    handleNavigation(url);
    return { action: "deny" };
  });

  window.once("closed", () => {
    activeWindow = null;
    if (settled) return;
    // Closing the window is the user's cancel: nothing is exchanged, nothing
    // is reported as an error, and the stored session is left untouched.
    settled = true;
    if (exchangeTimer) clearTimeout(exchangeTimer);
    exchangeTimer = null;
    activeServer?.close();
    activeServer?.closeAllConnections?.();
    activeServer = null;
    logger.log("[gog] sign-in window closed before GOG returned");
    focusLauncher();
  });

  window.once("ready-to-show", () => {
    if (!window.isDestroyed()) window.show();
  });

  exchangeTimer = setTimeout(
    () => fail("GOG sign-in timed out. Start it again from Integrations."),
    GOG_AUTH_WINDOW_TIMEOUT_MS
  );

  try {
    await window.loadURL(authUrl);
  } catch {
    fail(
      "GOG's sign-in page could not be loaded. Check the connection and try again."
    );
  }
};

export const closeGogSignInWindow = () => {
  closeActive();
};

/** Used by the packaged fixture run to assert the window opened and closed. */
export const isGogSignInWindowOpen = () =>
  Boolean(activeWindow && !activeWindow.isDestroyed());

export { parseGogCallbackCode };
