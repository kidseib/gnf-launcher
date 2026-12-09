#!/usr/bin/env node

/**
 * Packaged runtime smoke test.
 *
 * Unlike a "does the window open" check, this drives the built Electron app
 * through the Chrome DevTools Protocol and asserts that signed-out discovery
 * actually renders: Home cards, Catalogue results and filters, game details,
 * artwork, settings, Big Picture and the download-source error path.
 *
 * Usage:
 *   node scripts/smoke-packaged-runtime.mjs --app dist/linux-unpacked/hydra
 *   node scripts/smoke-packaged-runtime.mjs --app "dist/win-unpacked/...exe"
 */
import { spawn, spawnSync } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import {
  cleanupNewPortableExtractions,
  snapshotPortableExtractions,
} from "./portable-temp-cleanup.mjs";

const args = process.argv.slice(2);
const appArgIndex = args.indexOf("--app");
const explicitApp = appArgIndex >= 0 ? args[appArgIndex + 1] : undefined;
const headed = args.includes("--headed");
// `core` proves the packaged app starts and its local surfaces work without
// any external service. `live` adds discovery, catalogue and artwork checks
// that need the public API. Release gating uses core; live is a diagnostic.
const suiteArg = args.find((arg) => arg.startsWith("--suite="))?.split("=")[1];
const suite = suiteArg ?? "all";
if (!["all", "core", "live"].includes(suite)) {
  console.error(`Unknown --suite=${suiteArg}; expected all, core or live`);
  process.exit(2);
}

const findExecutableInDirectory = async (directory) => {
  const preferred = [
    "hydra-more-integrations",
    "gnf-launcher.exe",
    "GNF Launcher.exe",
    "hydra-more-integrations.exe",
    "hydra",
    "Hydra More Integrations.exe",
    "Hydra.exe",
  ];
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);

  for (const name of preferred) {
    const match = files.find(
      (file) => file.toLowerCase() === name.toLowerCase()
    );
    if (match) return path.join(directory, match);
  }

  // Fall back to a large executable, skipping helpers such as chrome-sandbox.
  const skipped = new Set([
    "chrome-sandbox",
    "chrome_crashpad_handler",
    "elevate.exe",
  ]);
  for (const name of files) {
    if (skipped.has(name)) continue;
    const candidate = path.join(directory, name);
    const stats = await fs.stat(candidate);
    if (stats.size < 5 * 1024 * 1024) continue;
    if (process.platform === "win32") {
      if (name.toLowerCase().endsWith(".exe")) return candidate;
      continue;
    }
    try {
      await fs.access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // not executable
    }
  }
  return null;
};

const findApp = async () => {
  if (explicitApp) {
    const resolved = path.resolve(explicitApp);
    const stats = await fs.stat(resolved).catch(() => null);
    if (stats?.isDirectory()) {
      const executable = await findExecutableInDirectory(resolved);
      if (executable) return executable;
      throw new Error(`No executable found in ${resolved}`);
    }
    return resolved;
  }

  const candidates =
    process.platform === "win32"
      ? [
          "dist/win-unpacked/GNF Launcher.exe",
          "dist/win-unpacked/Hydra.exe",
          "dist/win-unpacked/Hydra More Integrations.exe",
        ]
      : process.platform === "darwin"
        ? [
            "dist/mac/GNF Launcher.app/Contents/MacOS/GNF Launcher",
            "dist/mac/Hydra More Integrations.app/Contents/MacOS/Hydra More Integrations",
          ]
        : [
            "dist/linux-unpacked/hydra",
            "dist/linux-unpacked/hydra-more-integrations",
            "dist/linux-unpacked/GNF Launcher",
            "dist/linux-unpacked/Hydra More Integrations",
          ];

  for (const candidate of candidates) {
    try {
      await fs.access(path.resolve(candidate));
      return path.resolve(candidate);
    } catch {
      // try the next one
    }
  }

  throw new Error(
    `Could not find a packaged app. Looked for:\n${candidates.join("\n")}`
  );
};

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const waitForExit = async (child, timeoutMs) => {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    delay(timeoutMs).then(() => false),
  ]);
};

const launcherPids = (port) => {
  const result = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-EncodedCommand",
      Buffer.from(
        `@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'GNF Launcher.exe' -and $_.CommandLine -and $_.CommandLine.Contains('--remote-debugging-port=${port}') }).ProcessId`,
        "utf16le"
      ).toString("base64"),
    ],
    { encoding: "utf8", windowsHide: true }
  );
  return (result.stdout ?? "")
    .split(/\s+/)
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
};

const closeLauncherPort = async (port) => {
  if (!port) return;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const pids = launcherPids(port);
    if (pids.length === 0) return;
    for (const pid of pids) {
      // Ask the whole tree to close before force-terminating it. The portable
      // wrapper can only remove its extraction after the Electron child exits.
      spawnSync("taskkill", ["/PID", String(pid), "/T"], {
        stdio: "ignore",
        windowsHide: true,
      });
    }
    await delay(1_000);
    if (launcherPids(port).length === 0) return;
  }
  for (const pid of launcherPids(port)) {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  }
  await delay(1_000);
};

const waitForPageTarget = async (url, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find(
          (target) => target.type === "page" && target.webSocketDebuggerUrl
        );
        if (page) return page;
        lastError = new Error(`no page target among ${targets.length}`);
      } else {
        lastError = new Error(`HTTP ${response.status}`);
      }
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message}`);
};

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      this.events.push(message);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30_000).unref();
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        `Evaluation failed: ${
          result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text
        }`
      );
    }
    return result.result?.value;
  }

  async waitFor(expression, description, timeoutMs = 45_000) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      try {
        last = await this.evaluate(expression);
        if (last) return last;
      } catch (error) {
        last = error.message;
      }
      await delay(300);
    }
    throw new Error(`Timed out waiting for ${description} (last=${last})`);
  }
}

const results = [];
let runtimeCdp;
let runtimeOutput = "";
const check = (name, condition, detail) => {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(
    `${condition ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`
  );
};

const main = async () => {
  const appPath = await findApp();
  const portableTempSnapshot =
    process.platform === "win32" ? snapshotPortableExtractions() : null;
  const port = await getFreePort();
  const profileDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "hydra-runtime-smoke-")
  );

  console.log(`Launching ${appPath}`);
  console.log(`Profile: ${profileDir}`);
  console.log(`CDP port: ${port}`);

  const child = spawn(
    appPath,
    [
      `--remote-debugging-port=${port}`,
      "--disable-gpu",
      "--no-sandbox",
      ...(headed ? [] : []),
    ],
    {
      env: {
        ...process.env,
        MI_PROFILE_DIR: profileDir,
        MI_PROFILE_MODE: "separate",
        ELECTRON_ENABLE_LOGGING: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );

  runtimeOutput = "";
  child.stdout.on("data", (chunk) => (runtimeOutput += chunk.toString()));
  child.stderr.on("data", (chunk) => (runtimeOutput += chunk.toString()));

  let ws;
  let cdp;
  try {
    const page = await waitForPageTarget(
      `http://127.0.0.1:${port}/json/list`,
      90_000
    );

    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    cdp = new Cdp(ws);
    runtimeCdp = cdp;
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Log.enable");

    await cdp.waitFor(
      "document.readyState === 'complete' && Boolean(document.querySelector('.home__content, .catalogue, .library'))",
      "application shell"
    );

    if (suite !== "core") {
      // Home: signed-out Hot Now must render cards from the API.
      await cdp.evaluate("location.hash = '#/'");
      const homeCards = await cdp.waitFor(
        "document.querySelectorAll('.home__cards .game-card, .home__cards a[href*=\"#/game/\"]').length",
        "Home catalogue cards"
      );
      check(
        "Home renders catalogue cards",
        homeCards >= 1,
        `${homeCards} card(s)`
      );
      check(
        "Home is not showing the service error",
        !(await cdp.evaluate(
          "Boolean(document.querySelector('.home__error'))"
        )),
        ""
      );

      // Remote artwork is decoded asynchronously. Reading naturalWidth once can
      // race the image load on a cold profile, so poll until the card image has
      // actually decoded instead of treating 0 as a permanent failure.
      const homeArtwork = await cdp
        .waitFor(
          `(() => {
          const image = document.querySelector('.home__cards img');
          if (!image) return null;
          const src = image.currentSrc || image.src;
          if (!src.startsWith('http') || image.naturalWidth === 0) return null;
          return { src, width: image.naturalWidth };
        })()`,
          "Home artwork",
          20_000
        )
        .catch(() => null);
      check(
        "Home artwork loads",
        Boolean(homeArtwork?.src?.startsWith("http")) && homeArtwork.width > 0,
        homeArtwork
          ? `${homeArtwork.width}px ${homeArtwork.src?.slice(0, 80)}`
          : "no decoded image"
      );

      // Artwork pipeline used by the library must resolve public assets.
      const gameAssets = await cdp.evaluate(
        `window.electron.getGameAssets('730', 'steam').then((assets) => ({ icon: assets?.iconUrl ?? null, library: assets?.libraryHeroImageUrl ?? assets?.libraryImageUrl ?? null })).catch((error) => ({ error: String(error?.message ?? error) }))`
      );
      check(
        "Game artwork pipeline returns public images",
        Boolean(gameAssets?.icon || gameAssets?.library),
        JSON.stringify(gameAssets).slice(0, 240)
      );

      // Catalogue: results and filter metadata.
      await cdp.evaluate("location.hash = '#/catalogue'");
      const catalogueCards = await cdp.waitFor(
        "document.querySelectorAll('.catalogue__games-container .game-item').length",
        "Catalogue results"
      );
      check(
        "Catalogue renders results",
        catalogueCards >= 1,
        `${catalogueCards} result(s)`
      );

      const resultCountText = await cdp.evaluate(
        "document.querySelector('.catalogue__result-count')?.textContent ?? ''"
      );
      const resultCount = Number(
        resultCountText.match(/[\d.,]+/)?.[0]?.replace(/[.,]/g, "") ?? ""
      );
      check(
        "Catalogue count is populated",
        Number.isFinite(resultCount) && resultCount > 0,
        resultCountText.trim()
      );

      const filters = await cdp.evaluate(`(() => {
      const sections = [...document.querySelectorAll('.catalogue__filters-container section, .catalogue__filters-container .filter-section')];
      return {
        sections: sections.length,
        items: document.querySelectorAll('.catalogue__filters-container input, .catalogue__filters-container button').length,
      };
    })()`);
      check(
        "Catalogue filters are populated",
        filters.items >= 1,
        JSON.stringify(filters)
      );

      // Game details from the first result.
      await cdp.evaluate(
        "document.querySelector('.catalogue__games-container .game-item__content-link')?.click()"
      );
      await cdp.waitFor(
        "location.hash.startsWith('#/game/')",
        "game details route"
      );
      const details = await cdp.waitFor(
        `(() => {
        const wrapper = document.querySelector('.game-details__wrapper');
        return wrapper ? document.body.innerText.trim().slice(0, 160) : '';
      })()`,
        "game details content"
      );
      check("Game details render", Boolean(details), details);
    }

    // Settings route.
    await cdp.evaluate("location.hash = '#/settings'");
    const settingsText = await cdp.waitFor(
      "document.body.innerText.length > 100 ? document.body.innerText : ''",
      "settings route"
    );
    check(
      "Settings renders",
      settingsText.length > 100,
      `${settingsText.length} chars`
    );

    // Big Picture route.
    await cdp.evaluate("location.hash = '#/big-picture'");
    const bigPicture = await cdp.waitFor(
      "Boolean(document.querySelector('.big-picture__app'))",
      "Big Picture route"
    );
    check("Big Picture renders", Boolean(bigPicture), "");

    if (suite !== "core") {
      // This fetches example.com, so it belongs to the live suite. `core` must
      // make no external request at all.
      // Download-source validation must return a specific error, not a generic one.
      const sourceError = await cdp.evaluate(`(async () => {
      try {
        await window.electron.addDownloadSource('https://example.com/not-a-source.json');
        return 'unexpected-success';
      } catch (error) {
        return String(error?.message ?? error);
      }
    })()`);
      check(
        "Download-source validation reports the service reason",
        typeof sourceError === "string" &&
          sourceError !== "unexpected-success" &&
          /download-source|source-unreachable|rejected|unreachable/i.test(
            sourceError
          ),
        String(sourceError).slice(0, 200)
      );
    }

    // Offline/local library path must remain available without an account.
    const librarySize = await cdp.evaluate(
      "window.electron.getLibrary().then((games) => Array.isArray(games) ? games.length : -1)"
    );
    check(
      "Local library loads while signed out",
      librarySize >= 0,
      `${librarySize} game(s)`
    );

    const consoleErrors = cdp.events
      .filter((event) => event.method === "Runtime.exceptionThrown")
      .map(
        (event) =>
          event.params?.exceptionDetails?.exception?.description ??
          event.params?.exceptionDetails?.text
      )
      .filter(Boolean);
    check(
      "No uncaught renderer exceptions",
      consoleErrors.length === 0,
      consoleErrors.slice(0, 3).join(" | ")
    );
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    // Close the Electron process first. The portable wrapper owns the
    // extraction and removes it when its child exits; killing the wrapper
    // first can leave both a mapped launcher and its temporary directory.
    if (process.platform === "win32") await closeLauncherPort(port);
    if (!(await waitForExit(child, 5_000))) {
      child.kill();
      if (!(await waitForExit(child, 5_000))) {
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true,
        });
        await waitForExit(child, 5_000);
      }
    }
    await fs.rm(profileDir, { recursive: true, force: true }).catch(() => {});
    if (portableTempSnapshot) {
      const cleanup = await cleanupNewPortableExtractions(portableTempSnapshot);
      if (cleanup.removed.length > 0) {
        console.log(
          `Removed ${cleanup.removed.length} portable extraction director${cleanup.removed.length === 1 ? "y" : "ies"}.`
        );
      }
      if (cleanup.remaining.length > 0) {
        // Cleanup failure must fail the smoke even if the launch succeeded.
        // eslint-disable-next-line no-unsafe-finally
        throw new Error(
          `Portable extraction cleanup left ${cleanup.remaining.join(", ")}`
        );
      }
    }
  }

  const failed = results.filter((result) => !result.ok);
  if (failed.length > 0) {
    console.error(`\n${failed.length} runtime smoke check(s) failed.`);
    console.error(runtimeOutput.split("\n").slice(-80).join("\n"));
    process.exit(1);
  }

  console.log(`\nAll ${results.length} runtime smoke checks passed.`);
};

const printRuntimeDiagnostics = async (cdp, output) => {
  if (cdp) {
    try {
      const diagnostics = await cdp.evaluate(`(async () => {
        const result = {
          hash: location.hash,
          body: document.body?.innerText?.slice(0, 1500) ?? "",
          homeError: document.querySelector('.home__error')?.textContent ?? null,
          homeState: document.querySelector('.home__content')?.className ?? null,
        };
        try {
          const response = await fetch('https://hydra-api-us-east-1.losbroxas.org/catalogue/hot');
          result.api = { status: response.status, body: (await response.text()).slice(0, 300) };
        } catch (error) {
          result.api = { error: String(error?.message ?? error) };
        }
        try {
          const data = await window.electron.hydraApi.get('/catalogue/hot', {
            params: { take: 1, skip: 0, downloadSourceIds: [] },
            needsAuth: false,
          });
          result.hydraApi = { ok: true, items: Array.isArray(data) ? data.length : null };
        } catch (error) {
          result.hydraApi = { ok: false, error: String(error?.message ?? error) };
        }
        return result;
      })()`);
      console.error(
        "Renderer diagnostics:",
        JSON.stringify(diagnostics, null, 2)
      );
    } catch (error) {
      console.error("Renderer diagnostics failed:", error.message);
    }
    const messages = cdp.events
      .filter((event) =>
        [
          "Runtime.consoleAPICalled",
          "Runtime.exceptionThrown",
          "Log.entryAdded",
        ].includes(event.method)
      )
      .slice(-20)
      .map((event) => JSON.stringify(event.params).slice(0, 500));
    if (messages.length) {
      console.error("Renderer events:\n" + messages.join("\n"));
    }
  }
  if (output.trim()) {
    console.error(
      "Application output (tail):\n" + output.split("\n").slice(-120).join("\n")
    );
  }
};

main().catch(async (error) => {
  console.error("Runtime smoke test crashed:", error);
  await printRuntimeDiagnostics(runtimeCdp, runtimeOutput);
  process.exit(1);
});
