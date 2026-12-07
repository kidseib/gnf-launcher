import { BrowserWindow, type WebContents } from "electron";

import { logger } from "../logger";
import { WindowManager } from "../window-manager";
import {
  GOG_AUTH_WINDOW_TIMEOUT_MS,
  buildGogWindowMessagePage,
  createGogAuthState,
  redactGogSecrets,
  resolveGogCallbackAction,
  withGogAuthState,
} from "./gog-auth-callback.js";

type GogAuthWindowDeps = {
  authUrl: string;
  /** Exchanges the code in the main process only; tokens never reach a window. */
  complete: (code: string) => Promise<unknown>;
  notifyConnected: () => void;
  notifyError: (message: string) => void;
  /** The user closed the window themselves: nothing changed, no red error. */
  notifyCancelled?: () => void;
  /**
   * Runs after the window closes and the card has been told the link worked.
   * The owned-library import can take a while on large accounts, so it must
   * not keep the GOG page in front of the user.
   */
  afterConnected?: () => Promise<unknown> | unknown;
};

let activeWindow: BrowserWindow | null = null;
let activeChildren: BrowserWindow[] = [];
// Windows closed because a new sign-in attempt replaced them. Their close is
// not a user cancellation and must not report over the newer attempt.
const replacedWindows = new WeakSet<BrowserWindow>();

const closeActive = () => {
  const children = activeChildren;
  activeChildren = [];
  for (const child of children) {
    if (!child.isDestroyed()) child.destroy();
  }
  const window = activeWindow;
  activeWindow = null;
  if (window && !window.isDestroyed()) window.destroy();
};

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
  notifyCancelled,
  afterConnected,
}: GogAuthWindowDeps) => {
  if (activeWindow) replacedWindows.add(activeWindow);
  closeActive();

  const parent = WindowManager.mainWindow;
  // The popup GOG opens for social sign-in must share the sign-in window's
  // disposable cookies, or the provider would come back to a different
  // session and never complete the hand-off.
  const partition = `gog-auth-${Date.now()}`;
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
      partition,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  activeWindow = window;
  // Attempt-local children. A later attempt replaces the module-level list,
  // so settling this attempt must not clean up the newer attempt's popups.
  const children: BrowserWindow[] = [];
  activeChildren = children;
  window.removeMenu();

  const state = createGogAuthState();
  const signInUrl = withGogAuthState(authUrl, state);

  let settled = false;
  let exchanging = false;
  let exchangeTimer: NodeJS.Timeout | null = null;

  const focusLauncher = () => {
    const main = WindowManager.mainWindow;
    if (!main || main.isDestroyed()) return;
    main.show();
    main.focus();
  };

  const clearTimer = () => {
    if (exchangeTimer) clearTimeout(exchangeTimer);
    exchangeTimer = null;
  };

  const closeOwned = () => {
    for (const child of children) {
      if (!child.isDestroyed()) child.destroy();
    }
    children.length = 0;
    if (activeWindow === window) {
      activeWindow = null;
      activeChildren = [];
    }
    if (!window.isDestroyed()) window.destroy();
  };

  /** Runs once: closes this attempt's window, then tells the launcher. */
  const settle = (outcome: () => void) => {
    if (settled) return;
    settled = true;
    clearTimer();
    closeOwned();
    focusLauncher();
    outcome();
  };

  const fail = (message: string) => {
    // An exchange that is already running owns the outcome: a page load can
    // abort while the token request is in flight, and reporting a failure then
    // would fight the saved session.
    if (exchanging) return;
    logger.warn("[gog] sign-in did not complete");
    settle(() => notifyError(message));
  };

  /**
   * GOG itself dropped the return code (or the code was already used). Closing
   * silently would look like the app swallowed the sign-in, so the window keeps
   * a GNF page that says what happened and has an explicit Close button.
   */
  const showTerminalPage = (message: string) => {
    if (settled || exchanging) return;
    settled = true;
    clearTimer();
    focusLauncher();
    notifyError(message);
    if (window.isDestroyed()) return;
    const page = buildGogWindowMessagePage(message);
    void window
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
      .catch(() => {
        if (!window.isDestroyed()) window.destroy();
      });
  };

  const exchange = async (code: string) => {
    exchanging = true;
    try {
      await complete(code);
      exchanging = false;
      settle(() => notifyConnected());
      if (afterConnected) {
        void Promise.resolve()
          .then(afterConnected)
          .catch((error) => {
            logger.warn(
              `[gog] library import after sign-in failed: ${redactGogSecrets(
                error instanceof Error ? error.message : String(error)
              )}`
            );
          });
      }
    } catch (error) {
      exchanging = false;
      logger.warn("[gog] code exchange failed");
      const message =
        error instanceof Error && error.message
          ? redactGogSecrets(error.message)
          : "GOG accepted the sign-in but GNF could not finish linking. Sign in again.";
      // A rejected code is a retry, not a crash: show the reason in the window
      // the user is already looking at, then let them close it.
      if (error instanceof Error && /not accepted|expired/i.test(message)) {
        showTerminalPage(message);
        return;
      }
      if (!settled) {
        settled = true;
        clearTimer();
        closeActive();
        focusLauncher();
        notifyError(message);
      }
    }
  };

  const finish = (code: string) => {
    if (settled || exchanging) return;
    void exchange(code);
  };

  const handleNavigation = (href: string) => {
    if (settled) return;
    // GOG returns to its registered https page; the loopback callback is only
    // a fixture/dev parser path. In production there is no local endpoint that
    // could accept a forwarded code, so a local process cannot inject one.
    const action = resolveGogCallbackAction(href, null, state);
    if (!action) return;
    if (action.kind === "exchange") finish(action.code);
    else if (action.kind === "error") {
      if (action.retryInWindow) showTerminalPage(action.message);
      else fail(action.message);
    }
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

  const attachPage = (contents: WebContents, primary: boolean) => {
    contents.on("will-navigate", (navigationEvent, url) =>
      intercept(navigationEvent, url)
    );
    contents.on("will-redirect", (navigationEvent, url) =>
      intercept(navigationEvent, url)
    );
    // `will-navigate` is not emitted for every programmatic renderer
    // navigation. GOG's login can hand off with `location.replace`, so the
    // start of the navigation is checked too: the return page is caught even
    // if it was already committing, and the window is closed before the user
    // can ever see GOG's blank page.
    contents.on(
      "did-start-navigation",
      (_event, url, isInPlace, isMainFrame) => {
        if (!isMainFrame || isInPlace) return;
        handleNavigation(url);
      }
    );
    contents.on("will-frame-navigate", (details) => {
      if (!details.isMainFrame) handleNavigation(details.url);
    });
    contents.on("did-navigate", (_event, url) => handleNavigation(url));

    contents.on(
      "did-fail-load",
      (_event, errorCode, description, url, isMainFrame) => {
        // ERR_ABORTED is the success-page navigation cancelled above, and a
        // popup that closes during a social hand-off is not a failure of the
        // whole sign-in.
        if (!isMainFrame || errorCode === -3 || settled) return;
        logger.warn(
          `[gog] sign-in page load failed (${errorCode}) ${redactGogSecrets(url)}`
        );
        if (!primary) return;
        fail(
          description
            ? `GOG's sign-in page could not be loaded (${description}). Check the connection and try again.`
            : "GOG's sign-in page could not be loaded. Check the connection and try again."
        );
      }
    );

    contents.setWindowOpenHandler(({ url }) => {
      if (settled) return { action: "deny" };
      // A callback opened as a popup is handled exactly like a navigation.
      if (resolveGogCallbackAction(url, null, state)) {
        handleNavigation(url);
        return { action: "deny" };
      }
      if (!/^https?:\/\//i.test(url)) return { action: "deny" };
      // Social sign-in (Google, Steam, Discord, Xbox) happens in a popup.
      // Denying it stranded the user on GOG's spinner; open it in a child we
      // can see and inspect instead.
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          parent: window,
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: {
            partition,
            sandbox: true,
            nodeIntegration: false,
            contextIsolation: true,
          },
        },
      };
    });

    contents.on("did-create-window", (child) => {
      if (settled) {
        if (!child.isDestroyed()) child.destroy();
        return;
      }
      children.push(child);
      attachPage(child.webContents, false);
      child.once("closed", () => {
        const index = children.indexOf(child);
        if (index >= 0) children.splice(index, 1);
      });
    });
  };

  attachPage(window.webContents, true);

  window.once("closed", () => {
    const current = activeWindow === window;
    if (current) activeWindow = null;
    for (const child of children) {
      if (!child.isDestroyed()) child.destroy();
    }
    children.length = 0;
    if (current) activeChildren = [];
    // A newer attempt replaced this one; its window owns the card's outcome.
    if (replacedWindows.has(window)) {
      settled = true;
      clearTimer();
      return;
    }
    // The code has already been received and is being exchanged. Closing the
    // window now is not a cancel: the session may already be saved, and the
    // exchange owns the final success/error report.
    if (exchanging) return;
    if (settled) return;
    // Closing the window is the user's cancel: nothing is exchanged, nothing
    // is reported as an error, and the stored session is left untouched.
    settled = true;
    clearTimer();
    logger.log("[gog] sign-in window closed before GOG returned");
    focusLauncher();
    notifyCancelled?.();
  });

  window.once("ready-to-show", () => {
    if (!window.isDestroyed()) window.show();
  });

  exchangeTimer = setTimeout(
    () => fail("GOG sign-in timed out. Start it again from Integrations."),
    GOG_AUTH_WINDOW_TIMEOUT_MS
  );

  try {
    await window.loadURL(signInUrl);
  } catch (error) {
    // A cancelled navigation (the return page above) also rejects loadURL;
    // it is the expected end of a successful hand-off, not a load failure.
    if (settled || exchanging) return;
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "ERR_ABORTED" || code === -3) return;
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
