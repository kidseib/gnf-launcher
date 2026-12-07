/**
 * Real-Electron proof for GOG's sign-in window.
 *
 * Usage: electron scripts/gog-auth-window.e2e.cjs
 *
 * It bundles the production window module with tiny stubs for the main-window
 * manager and logger, starts a local HTTP stand-in for GOG and drives every
 * return path through a real BrowserWindow: a 302 redirect, a JavaScript
 * navigation, a popup, a code-less success page, a mismatched state, a cancel
 * and a rejected code. Windows stay hidden; nothing touches the user's screen.
 */

const { app, BrowserWindow } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");

// The harness must never flash a window at the person running it.
BrowserWindow.prototype.show = function showNothing() {};
BrowserWindow.prototype.focus = function focusNothing() {};

const loadedUrls = [];
const debugEvents = [];
const createdWindows = [];
const originalLoadURL = BrowserWindow.prototype.loadURL;
BrowserWindow.prototype.loadURL = function trackedLoadURL(url, ...rest) {
  loadedUrls.push(String(url));
  return originalLoadURL.call(this, url, ...rest);
};

const buildModule = async () => {
  const esbuild = require("esbuild");
  const outfile = path.join(
    os.tmpdir(),
    `gnf-gog-window-e2e-${process.pid}.cjs`
  );
  const stub = (contents) => ({
    contents,
    loader: "js",
    resolveDir: projectRoot,
  });
  await esbuild.build({
    entryPoints: [
      path.join(projectRoot, "src/main/services/gog/gog-auth-window.ts"),
    ],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    external: ["electron"],
    logLevel: "silent",
    plugins: [
      {
        name: "gnf-e2e-stubs",
        setup(build) {
          build.onResolve({ filter: /(^|\/)window-manager$/ }, () => ({
            path: "stub-window-manager",
            namespace: "gnf-stub",
          }));
          build.onResolve({ filter: /(^|\/)logger$/ }, () => ({
            path: "stub-logger",
            namespace: "gnf-stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "gnf-stub" }, (args) =>
            args.path === "stub-window-manager"
              ? stub(
                  "export const WindowManager = { mainWindow: null, sendToAppWindows() {} };"
                )
              : stub(
                  "export const logger = { log(){}, info(){}, warn(){}, error(){} };"
                )
          );
        },
      },
    ],
  });
  const loaded = require(outfile);
  fs.rmSync(outfile, { force: true });
  return loaded;
};

const startFixture = async () => {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const state = url.searchParams.get("state") ?? "";
    const returnUrl = (extra) =>
      `https://embed.gog.com/on_login_success?origin=client&state=${encodeURIComponent(
        state
      )}${extra}`;
    const html = (body, status = 200) => {
      response.writeHead(status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(`<!doctype html><html><body>${body}</body></html>`);
    };

    if (url.pathname === "/auth-302") {
      response.writeHead(302, {
        location: returnUrl("&code=FIXTURE-REDIRECT-CODE"),
      });
      response.end();
      return;
    }
    if (url.pathname === "/auth-js") {
      html(
        `<script>window.addEventListener("load", () => setTimeout(() => location.replace(${JSON.stringify(
          returnUrl("&code=FIXTURE-JS-CODE")
        )}), 50))</script>`
      );
      return;
    }
    if (url.pathname === "/auth-blank") {
      response.writeHead(302, { location: returnUrl("") });
      response.end();
      return;
    }
    if (url.pathname === "/auth-bad-state") {
      response.writeHead(302, {
        location: `https://embed.gog.com/on_login_success?origin=client&state=wrong&code=FIXTURE-WRONG-STATE`,
      });
      response.end();
      return;
    }
    if (url.pathname === "/auth-popup") {
      html(
        `<script>window.open(${JSON.stringify(
          `/popup?state=${encodeURIComponent(state)}`
        )}, "_blank")</script>`
      );
      return;
    }
    if (url.pathname === "/popup") {
      html(
        `<script>location.replace(${JSON.stringify(
          `https://embed.gog.com/on_login_success?origin=client&state=${encodeURIComponent(
            state
          )}&code=FIXTURE-POPUP-CODE`
        )})</script>`
      );
      return;
    }
    if (url.pathname === "/auth-slow") {
      html("<p>waiting</p>");
      return;
    }
    html("<p>not a route</p>", 404);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      ),
  };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = async () => {
  await app.whenReady();
  // The harness runs every scenario in one process; closing the last sign-in
  // window must not quit the app between them.
  app.on("window-all-closed", () => {});
  app.on("browser-window-created", (_event, window) => {
    createdWindows.push(window);
    const contents = window.webContents;
    const record =
      (name) =>
      (...args) => {
        const values = args.filter(
          (arg) =>
            typeof arg === "string" ||
            typeof arg === "number" ||
            typeof arg === "boolean"
        );
        debugEvents.push([name, ...values.slice(0, 3)]);
      };
    contents.on("did-start-navigation", record("start"));
    contents.on("will-navigate", record("will-navigate"));
    contents.on("will-redirect", record("will-redirect"));
    contents.on("did-fail-load", record("fail"));
    contents.on("render-process-gone", record("render-gone"));
  });
  app.on("render-process-gone", (_event, contents, details) => {
    console.log("renderer gone", details.reason, details.exitCode);
  });
  process.on("uncaughtException", (error) => console.log("uncaught", error));
  process.on("unhandledRejection", (error) => console.log("unhandled", error));
  const { openGogSignInWindow, closeGogSignInWindow, isGogSignInWindowOpen } =
    await buildModule();
  const fixture = await startFixture();
  const failures = [];
  const check = (name, condition, detail = "") => {
    if (condition) {
      console.log(`ok - ${name}`);
    } else {
      failures.push(`${name}${detail ? `: ${detail}` : ""}`);
      console.log(`not ok - ${name}${detail ? `: ${detail}` : ""}`);
    }
  };

  const scenario = async ({
    pathName,
    complete,
    closeWhen,
    drive,
    timeoutMs = 6_000,
  }) => {
    const codes = [];
    let connected = 0;
    let cancelled = 0;
    let error = null;
    let afterConnected = 0;
    let resolveOutcome;
    const outcome = new Promise((resolve) => {
      resolveOutcome = resolve;
    });
    const done = (value) => resolveOutcome(value);
    const deps = {
      authUrl: `${fixture.base}${pathName}`,
      complete: async (code) => {
        codes.push(code);
        if (complete) return complete(code);
      },
      notifyConnected: () => {
        connected += 1;
        done("connected");
      },
      notifyError: (message) => {
        error = message;
        done("error");
      },
      notifyCancelled: () => {
        cancelled += 1;
        done("cancelled");
      },
      afterConnected: () => {
        afterConnected += 1;
      },
    };
    const started = openGogSignInWindow(deps).catch((cause) => {
      error = cause instanceof Error ? cause.message : String(cause);
      done("error");
    });
    if (closeWhen) {
      setTimeout(() => {
        closeGogSignInWindow();
      }, closeWhen);
    }
    if (drive) {
      await started;
      await wait(250);
      const window = createdWindows.at(-1);
      if (window && !window.isDestroyed()) {
        await drive(window).catch((cause) =>
          console.log("drive failed", cause?.message ?? cause)
        );
      }
    }
    const result = await Promise.race([
      outcome,
      wait(timeoutMs).then(() => "timeout"),
    ]);
    return {
      result,
      codes,
      connected,
      cancelled,
      error,
      afterConnected,
      windowOpen: isGogSignInWindowOpen(),
    };
  };

  const redirect = await scenario({ pathName: "/auth-302" });
  check(
    "302 return exchanges GOG's code",
    redirect.result === "connected",
    redirect.result
  );
  check(
    "302 code is the one GOG sent",
    redirect.codes[0] === "FIXTURE-REDIRECT-CODE"
  );
  check("success tells the card once", redirect.connected === 1);
  check(
    "post-link import runs after the window closes",
    redirect.afterConnected === 1
  );
  check("window is gone after success", redirect.windowOpen === false);

  const js = await scenario({
    pathName: "/auth-slow",
    drive: async (window) => {
      const current = new URL(window.webContents.getURL());
      const state = current.searchParams.get("state") ?? "";
      await window.webContents.executeJavaScript(
        `location.replace(${JSON.stringify(
          `https://embed.gog.com/on_login_success?origin=client&state=${encodeURIComponent(
            state
          )}&code=FIXTURE-JS-CODE`
        )})`
      );
    },
  });
  console.log("events", JSON.stringify(debugEvents.slice(-12)));
  check(
    "JavaScript return exchanges GOG's code",
    js.codes[0] === "FIXTURE-JS-CODE",
    `${js.result} ${js.error ?? ""}`
  );

  const early = await scenario({ pathName: "/auth-js" });
  check(
    "a return before the first page finishes loading still completes",
    early.codes[0] === "FIXTURE-JS-CODE",
    `${early.result} ${early.error ?? ""}`
  );

  const popup = await scenario({ pathName: "/auth-popup" });
  check(
    "a popup hand-off is not blocked",
    popup.codes[0] === "FIXTURE-POPUP-CODE",
    `${popup.result} ${popup.error ?? ""}`
  );

  const blank = await scenario({ pathName: "/auth-blank" });
  check("a code-less success reports a retry", blank.result === "error");
  check(
    "code-less message is actionable",
    /did not send an authorization code/.test(blank.error ?? "")
  );
  check("code-less window stays on GNF's page", blank.windowOpen === true);
  check(
    "the terminal page replaced GOG's blank page",
    loadedUrls.some((url) => url.startsWith("data:text/html")),
    loadedUrls.at(-1)?.slice(0, 80)
  );
  closeGogSignInWindow();
  await wait(100);
  check("terminal page can be closed", isGogSignInWindowOpen() === false);

  const badState = await scenario({ pathName: "/auth-bad-state" });
  check(
    "a stale state is refused",
    badState.result === "error" && badState.codes.length === 0
  );
  check(
    "stale-state message names the attempt",
    /different attempt/.test(badState.error ?? "")
  );
  closeGogSignInWindow();

  const cancel = await scenario({ pathName: "/auth-slow", closeWhen: 700 });
  check(
    "closing the window is a cancel",
    cancel.result === "cancelled" && cancel.codes.length === 0
  );
  check("cancel does not report an error", cancel.connected === 0);
  check("cancel reports to the card once", cancel.cancelled === 1);

  const rejected = await scenario({
    pathName: "/auth-302",
    complete: async () => {
      throw new Error(
        "That GOG sign-in code was not accepted or has already been used. Start the sign-in again to get a fresh one."
      );
    },
  });
  check("a rejected code is a retry", rejected.result === "error");
  check(
    "rejected code keeps an explanation window",
    rejected.windowOpen === true
  );
  closeGogSignInWindow();

  const closedDuringExchange = await scenario({
    pathName: "/auth-302",
    complete: async () => {
      // The code is already in the main process; closing the window now must
      // not turn a session that is about to be saved into a cancellation.
      setTimeout(() => closeGogSignInWindow(), 100);
      await wait(600);
    },
  });
  check(
    "closing during the exchange still reports the connected session",
    closedDuringExchange.result === "connected" &&
      closedDuringExchange.cancelled === 0,
    `${closedDuringExchange.result} cancelled=${closedDuringExchange.cancelled}`
  );
  check(
    "closing during the exchange does not report an error",
    closedDuringExchange.error === null
  );

  let firstExchangeStarted;
  let firstExchangeFinished;
  let firstNotifications = 0;
  const firstStarted = new Promise((resolve) => {
    firstExchangeStarted = resolve;
  });
  const firstFinished = new Promise((resolve) => {
    firstExchangeFinished = resolve;
  });
  void openGogSignInWindow({
    authUrl: `${fixture.base}/auth-302`,
    complete: async () => {
      firstExchangeStarted();
      await wait(500);
      firstExchangeFinished();
    },
    notifyConnected: () => {
      firstNotifications += 1;
    },
    notifyError: () => {
      firstNotifications += 1;
    },
    notifyCancelled: () => {
      firstNotifications += 1;
    },
  }).catch(() => {});
  await firstStarted;
  const secondExchangePromise = scenario({
    pathName: "/auth-302",
    complete: async () => {
      await wait(700);
    },
  });
  await firstFinished;
  await wait(100);
  check(
    "a superseded exchange leaves the newer sign-in window open",
    isGogSignInWindowOpen() === true
  );
  check(
    "a superseded attempt does not report over the newer one",
    firstNotifications === 0
  );
  const secondExchange = await secondExchangePromise;
  check(
    "the newer attempt still reports connected",
    secondExchange.result === "connected",
    String(secondExchange.result)
  );

  await fixture.close();
  console.log(failures.length === 0 ? "PASS" : `FAIL (${failures.length})`);
  app.exit(failures.length === 0 ? 0 : 1);
};

run().catch((error) => {
  console.error(error);
  app.exit(1);
});
