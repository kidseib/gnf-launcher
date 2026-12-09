#!/usr/bin/env node
/**
 * Beta-readiness matrix for the real built app.
 *
 * Launches `out/` under Electron with an isolated profile whose library and
 * save-sync config are seeded, drives the screens through the Chrome DevTools
 * Protocol, records pass/fail with what was on screen, and writes screenshots.
 *
 * Usage:
 *   node scripts/qa/beta-matrix.mjs --scale 1
 *   node scripts/qa/beta-matrix.mjs --scale 1.25
 *   node scripts/qa/beta-matrix.mjs --scale 1 --save-sync 0
 *   node scripts/qa/beta-matrix.mjs --scale 1 --empty-library --out <dir> --report <file>
 *   node scripts/qa/beta-matrix.mjs --scale 1 --unreachable-folder --out <dir> --report <file>
 *
 * `--previews` also writes 900px copies for local inspection; it is off by
 * default so a run leaves the repo clean.
 *
 * Not a CI test: it needs a built app (`yarn build`) and, on Windows, a desktop
 * session. It never touches the user's own profile: GNF_PROFILE_DIR points at
 * a temp directory.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import sharp from "sharp";
import { ClassicLevel } from "classic-level";

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};

const root = path.resolve(import.meta.dirname, "../..");
const expectedVersion = JSON.parse(
  await fs.readFile(path.join(root, "package.json"), "utf8")
).version;
const electron = path.join(root, "node_modules/electron/dist/electron.exe");
const scale = Number(argValue("--scale", "1"));
const outDir = path.resolve(
  root,
  argValue("--out", `docs/screenshots/qa-2026-12-08/${scale}x`)
);
const previewDir = path.join(root, "docs/screenshots/qa-probe/small");
const appDir = path.resolve(root, argValue("--app", "."));
const saveSyncShipped = argValue("--save-sync", "1") !== "0";
const keepProfile = args.includes("--keep-profile");
const emptyLibrary = args.includes("--empty-library");
const unreachableFolder = args.includes("--unreachable-folder");
const writePreviews = args.includes("--previews");
const scaleTag = `${scale}x`;
const longTitle =
  "The Extraordinarily Long Title of a Game Whose Name Refuses to Fit in Any Card: Definitive Remastered Collector's Edition";

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${scaleTag}] ${name}${detail ? ` — ${detail}` : ""}`
  );
};
const step = (name) => console.log(`\n-- [${scaleTag}] ${name}`);

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const waitForTarget = async (port, timeoutMs = 90_000) => {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      const targets = await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
      ).json();
      const page = targets.find(
        (t) => t.type === "page" && t.webSocketDebuggerUrl
      );
      if (page) return page;
      last = `targets=${targets.length}`;
    } catch (error) {
      last = error.message;
    }
    await delay(250);
  }
  throw new Error(`no page target: ${last}`);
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
        message.error
          ? pending.reject(new Error(message.error.message))
          : pending.resolve(message.result);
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
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text
      );
    }
    return result.result?.value;
  }
  async waitFor(expression, label, timeoutMs = 30_000) {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      try {
        last = await this.evaluate(expression);
        if (last) return last;
      } catch (error) {
        last = error.message;
      }
      await delay(250);
    }
    throw new Error(
      `timeout waiting for ${label} (last=${JSON.stringify(last)})`
    );
  }
}

const clickButtonByText = (text) => `(() => {
  const wanted = ${JSON.stringify(text)};
  const buttons = [...document.querySelectorAll('button, a[role=button], .sidebar__menu-item-button, .settings__sidebar-button')];
  const match = buttons.find((el) => (el.innerText ?? '').replace(/\\s+/g, ' ').trim().toLowerCase().startsWith(wanted.toLowerCase()));
  if (!match) return false;
  match.scrollIntoView({ block: 'center' });
  match.click();
  return true;
})()`;

const cardCount =
  "[...document.querySelectorAll('.library-game-card__wrapper')].length";

const seedProfile = async (
  profile,
  { seedGames = true, folderExists = true } = {}
) => {
  const fixture = path.join(profile, "qa-fixture");
  await fs.mkdir(fixture, { recursive: true });

  const launcher = path.join(fixture, "launch-probe.cmd");
  await fs.writeFile(
    launcher,
    "@echo off\r\necho launched > launched.txt\r\nexit /b 0\r\n"
  );
  const launchedMarker = path.join(fixture, "launched.txt");

  const db = new ClassicLevel(path.join(profile, "hydra-db"), {
    valueEncoding: "json",
  });
  await db.open();
  const games = db.sublevel("games", { valueEncoding: "json" });
  const base = {
    remoteId: null,
    isDeleted: false,
    iconUrl: null,
    libraryHeroImageUrl: null,
    logoImageUrl: null,
    playTimeInMilliseconds: 0,
    lastTimePlayed: null,
    addedToLibraryAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  if (seedGames) {
    await games.put("steam:730", {
      ...base,
      title: "Counter-Strike 2",
      objectId: "730",
      shop: "steam",
      playTimeInMilliseconds: 7_200_000,
      lastTimePlayed: new Date("2026-11-30T20:00:00.000Z"),
    });
    await games.put("custom:qa-long-title", {
      ...base,
      title: longTitle,
      objectId: "qa-long-title",
      shop: "custom",
      executablePath: launcher,
      playTimeInMilliseconds: 60_000,
    });
    await games.put("custom:qa-missing-exe", {
      ...base,
      title: "Fixture With A Missing Executable",
      objectId: "qa-missing-exe",
      shop: "custom",
      executablePath: path.join(fixture, "does-not-exist.exe"),
    });
  }
  await db.close();

  const saveSyncDir = path.join(profile, "save-sync");
  await fs.mkdir(saveSyncDir, { recursive: true });
  // A drive letter that does not exist on this host: the app must say so in
  // words rather than fail silently.
  const saveFolder = folderExists
    ? path.join(fixture, "save-sync-folder")
    : "Z:\\gnf-qa-unreachable";
  if (folderExists) await fs.mkdir(saveFolder, { recursive: true });
  await fs.writeFile(
    path.join(saveSyncDir, "config.json"),
    JSON.stringify(
      {
        version: 1,
        enabled: true,
        mode: "legacy",
        pluginId: null,
        backend: "folder",
        folderPath: saveFolder,
        games: {},
        providerSettings: {},
        failures: {},
        legacyMigratedAt: null,
        legacyRetiredAt: null,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );

  return { fixture, launcher, launchedMarker, saveFolder };
};

const port = await freePort();
const profile = await fs.mkdtemp(path.join(os.tmpdir(), `gnf-qa-${scale}x-`));
const seeded = await seedProfile(profile, {
  seedGames: !emptyLibrary,
  folderExists: !unreachableFolder,
});
await fs.mkdir(outDir, { recursive: true });
if (writePreviews) await fs.mkdir(previewDir, { recursive: true });

const child = spawn(
  electron,
  [
    appDir,
    `--remote-debugging-port=${port}`,
    "--disable-gpu",
    "--no-sandbox",
    ...(scale === 1 ? [] : [`--force-device-scale-factor=${scale}`]),
  ],
  {
    env: {
      ...process.env,
      GNF_PROFILE_DIR: profile,
      GNF_PROFILE_MODE: "separate",
      ...(saveSyncShipped ? {} : { GNF_SAVE_SYNC: "0" }),
    },
    // The fixture launcher writes `launched.txt` next to its working
    // directory, so give the app the fixture directory as its cwd.
    cwd: seeded.fixture,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  }
);
let appOutput = "";
child.stdout.on("data", (chunk) => (appOutput += chunk));
child.stderr.on("data", (chunk) => (appOutput += chunk));

let ws;
let cdp;
const shots = [];
const shot = async (name) => {
  const file = path.join(outDir, `${scaleTag}-${name}.png`);
  const capture = await cdp.send("Page.captureScreenshot", { format: "png" });
  await fs.writeFile(file, Buffer.from(capture.data, "base64"));
  shots.push(`${scaleTag}-${name}.png`);
  if (writePreviews) {
    await sharp(file)
      .resize({ width: 900 })
      .png()
      .toFile(path.join(previewDir, `${scaleTag}-${name}.png`));
  }
  return file;
};

try {
  step("launch");
  const target = await waitForTarget(port);
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  cdp = new Cdp(ws);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Log.enable");
  await cdp.send("Network.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: scale,
    mobile: false,
  });
  await cdp.waitFor("document.readyState === 'complete'", "load");
  await cdp.waitFor("document.body.innerText.length > 50", "shell", 90_000);
  const shell = await cdp.evaluate(`({
    sidebar: Boolean(document.querySelector('.sidebar')),
    navItems: document.querySelectorAll('.sidebar__menu-item').length,
    text: document.body.innerText.length,
  })`);
  check(
    "App boots with the sidebar and a rendered page",
    shell.sidebar && shell.navItems >= 6 && shell.text > 50,
    `${shell.navItems} nav item(s), ${shell.text} chars`
  );

  // 1. First launch / onboarding.
  step("first launch");
  await delay(2000);
  const bootstrap = await cdp.evaluate(`({
    hash: location.hash,
    hasOnboarding: Boolean(document.querySelector('[class*=onboarding]')),
    version: document.querySelector('.title-bar__version')?.innerText ?? null,
  })`);
  check(
    "First launch lands on Home, no onboarding overlay",
    (bootstrap.hash === "#/" || bootstrap.hash === "") &&
      !bootstrap.hasOnboarding,
    JSON.stringify({
      hash: bootstrap.hash,
      onboarding: bootstrap.hasOnboarding,
    })
  );
  check(
    "Title bar shows the product version",
    bootstrap.version === `v${expectedVersion}`,
    String(bootstrap.version)
  );

  // 2. Home.
  step("home");
  const home = await cdp.evaluate(`({
    cards: document.querySelectorAll('.home__cards .game-card, .home__cards a[href*="#/game/"]').length,
    error: document.querySelector('.home__error')?.innerText ?? null,
    spinners: document.querySelectorAll('.home [class*=skeleton]').length,
    hero: document.querySelector('.hero')?.innerText?.replace(/\\s+/g, ' ').trim().slice(0, 80) ?? null,
  })`);
  check(
    "Home renders featured catalogue cards",
    home.cards > 0,
    `${home.cards} card(s)`
  );
  check("Home shows no service error", !home.error, home.error ?? "");
  check(
    "Home hero renders",
    Boolean(home.hero),
    String(home.hero).slice(0, 60)
  );
  await shot("01-home");

  // 3. Library with seeded games, or its empty state.
  step(emptyLibrary ? "empty library" : "library with seeded games");
  await cdp.evaluate("location.hash = '#/library'");
  if (emptyLibrary) {
    await delay(2500);
    const emptyState = await cdp.evaluate(`({
      text: document.querySelector('.library__no-games')?.innerText?.replace(/\\s+/g, ' ').trim() ?? '',
      cards: ${cardCount},
      spinners: document.querySelectorAll('.library [class*=skeleton]').length,
    })`);
    check(
      "Empty library shows its empty state, not a blank page",
      emptyState.cards === 0 &&
        /your library is empty/i.test(emptyState.text) &&
        emptyState.spinners === 0,
      `${emptyState.cards} card(s): ${emptyState.text.slice(0, 140)}`
    );
    await shot("02-library-empty");
  } else {
    await cdp.waitFor(
      "document.body.innerText.includes('Counter-Strike 2')",
      "library cards",
      20_000
    );
    await delay(1500);
    const library = await cdp.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.library-game-card__wrapper')];
    const placeholderTitles = cards
      .map((card) => card.querySelector('.library-game-card__cover-title'))
      .filter(Boolean)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        const card = el.closest('.library-game-card__wrapper')?.getBoundingClientRect();
        return {
          text: el.innerText,
          width: rect.width,
          scrollWidth: el.scrollWidth,
          insideCard: !card || rect.bottom <= card.bottom + 1,
        };
      });
    const longTitle = placeholderTitles.find((t) => t.text.startsWith('The Extraordinarily Long Title'));
    return {
      cards: cards.length,
      placeholderTitles,
      longTitle,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  })()`);
    check(
      "Library lists the seeded games",
      library.cards >= 3,
      `${library.cards} card(s)`
    );
    check(
      "A game without cover art shows its title on the tile",
      Boolean(library.longTitle) && library.placeholderTitles.length >= 2,
      JSON.stringify(library.placeholderTitles.map((t) => t.text.slice(0, 30)))
    );
    check(
      "The long title stays inside its tile",
      Boolean(library.longTitle) &&
        library.longTitle.scrollWidth <=
          Math.ceil(library.longTitle.width) + 1 &&
        library.longTitle.insideCard,
      JSON.stringify(library.longTitle)
    );
    check(
      "Library does not scroll horizontally",
      library.overflowX <= 0,
      `overflow ${library.overflowX}px`
    );
    await shot("02-library");
  }

  // Everything below needs the seeded library; the empty-profile run stops
  // after the state it was launched to prove.
  if (!emptyLibrary) {
    // 4. Search / filter.
    step("search");
    await cdp.evaluate(`(() => {
    const input = document.querySelector('input[placeholder*="Search"], input[type=search], .search-bar input');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'Counter');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
    await delay(1500);
    const searchAfter = await cdp.evaluate(`({
    input: document.querySelector('input[placeholder*="Search"], input[type=search], .search-bar input')?.value ?? null,
    cards: ${cardCount},
    names: [...document.querySelectorAll('.library-game-card__cover-title')].map((e) => e.innerText),
  })`);
    check(
      "Search input accepts text",
      searchAfter.input === "Counter",
      String(searchAfter.input)
    );
    check(
      "Search narrows the library to the matching game",
      searchAfter.cards === 1 &&
        /Counter-Strike 2/.test(searchAfter.names.join(" ")),
      `${searchAfter.cards} card(s) ${searchAfter.names.join(" | ").slice(0, 80)}`
    );
    await shot("03-search");
    await cdp.evaluate(`(() => {
    const input = document.querySelector('input[placeholder*="Search"], input[type=search], .search-bar input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
    await delay(1000);

    // 5. Catalogue + filters.
    step("catalogue");
    await cdp.evaluate("location.hash = '#/catalogue'");
    await cdp.waitFor(
      "document.querySelectorAll('.catalogue__games-container .game-item').length > 0",
      "catalogue results",
      45_000
    );
    const catalogue = await cdp.evaluate(`({
    results: document.querySelectorAll('.catalogue__games-container .game-item').length,
    count: document.querySelector('.catalogue__result-count')?.innerText?.trim() ?? null,
    filters: document.querySelectorAll('.catalogue__filters-container input, .catalogue__filters-container button').length,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  })`);
    check(
      "Catalogue renders results",
      catalogue.results > 0,
      `${catalogue.results} result(s), count=${catalogue.count}`
    );
    check(
      "Catalogue filters are populated",
      catalogue.filters > 0,
      `${catalogue.filters} control(s)`
    );
    check(
      "Catalogue does not scroll horizontally",
      catalogue.overflowX <= 0,
      `overflow ${catalogue.overflowX}px`
    );
    // A promo modal can open over the catalogue; close it so the shot and the
    // filter act on the grid, and say whether it was there.
    const promoDismissed = await cdp.evaluate(`(() => {
    const close = [...document.querySelectorAll('.modal:not(.modal--closing) .modal__close-button')].find((button) => button.getClientRects().length > 0);
    if (!close) return false;
    close.click();
    return true;
  })()`);
    await delay(800);
    const filterClicked = await cdp.evaluate(`(() => {
    const sections = [...document.querySelectorAll('.filter-section')].map((section) => ({
      section,
      title: section.querySelector('.filter-section__title')?.innerText?.trim() ?? '',
    }));
    const usable = sections.filter(({ section }) => section.querySelector('input[type=checkbox], .checkbox-field input'));
    const target = usable.find(({ title }) => /^platforms?$/i.test(title)) ?? usable[0];
    if (!target) return null;
    const box = target.section.querySelector('input[type=checkbox], .checkbox-field input');
    if (!box) return null;
    box.scrollIntoView({ block: 'center' });
    box.click();
    return {
      label: (box.closest('label')?.innerText ?? 'filter').replace(/\\s+/g, ' ').trim().slice(0, 40),
      section: target.title || 'any',
    };
  })()`);
    await delay(4000);
    // Selecting a platform can open a promo; close every promo that appears so
    // the check and the screenshot show the catalogue itself.
    const promoTitles = await cdp.evaluate(`(async () => {
    const titles = [];
    for (let i = 0; i < 3; i += 1) {
      const close = [...document.querySelectorAll('.modal:not(.modal--closing) .modal__close-button')].find((button) => button.getClientRects().length > 0);
      if (!close) break;
      titles.push(document.querySelector('.modal__header-title')?.innerText?.trim() ?? '');
      close.click();
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    return titles;
  })()`);
    await delay(1500);
    const filtered = await cdp.evaluate(`({
    count: document.querySelector('.catalogue__result-count')?.innerText?.trim() ?? null,
    checked: document.querySelectorAll('.filter-section input:checked, .catalogue__filters-container input:checked').length,
    chips: document.querySelectorAll('.filter-item').length,
    dialogs: document.querySelectorAll('.modal[role=dialog]:not(.modal--closing)').length,
  })`);
    check(
      "Applying a catalogue filter changes the result set",
      Boolean(filterClicked) &&
        filtered.checked > 0 &&
        filtered.dialogs === 0 &&
        (filtered.count !== catalogue.count || filtered.chips > 0),
      `${filterClicked?.section}: ${filterClicked?.label} -> count ${catalogue.count} to ${filtered.count}, checked=${filtered.checked}, chips=${filtered.chips}, dialogs=${filtered.dialogs}, promos=${JSON.stringify(promoTitles)}, initial=${promoDismissed}`
    );
    await cdp.evaluate(
      "window.scrollTo(0, 0); document.querySelector('.catalogue')?.scrollTo?.(0, 0)"
    );
    await delay(400);
    await shot("04-catalogue");

    // 6. Game details of a seeded game.
    step("game details");
    await cdp.evaluate("location.hash = '#/library'");
    await delay(1500);
    const opened = await cdp.evaluate(`(() => {
    const card = [...document.querySelectorAll('.library-game-card__wrapper')]
      .find((c) => c.innerText.includes('Counter-Strike 2'));
    card?.click();
    return Boolean(card);
  })()`);
    await delay(3000);
    const details = await cdp.evaluate(`({
    hash: location.hash,
    text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 300),
    play: [...document.querySelectorAll('button')].some((b) => /^(play|launch)/i.test(b.innerText.trim())),
  })`);
    check(
      "Game details open from the library",
      Boolean(opened) && details.hash.startsWith("#/game/"),
      details.hash
    );
    await shot("05-game-details");

    // 7. Launch flow with the fixture executable.
    step("launch");
    const launchGame = await cdp.evaluate(`(async () => {
    location.hash = '#/library';
    await new Promise((r) => setTimeout(r, 1200));
    const card = [...document.querySelectorAll('.library-game-card__wrapper')]
      .find((c) => (c.querySelector('.library-game-card__cover-title')?.innerText ?? '').startsWith('The Extraordinarily Long Title'));
    if (!card) return 'no-card';
    card.click();
    await new Promise((r) => setTimeout(r, 2500));
    const button = [...document.querySelectorAll('button')].find((b) => /^(play|launch)/i.test(b.innerText.trim()));
    if (!button) return 'no-play';
    button.click();
    return location.hash;
  })()`);
    let launched = false;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      launched = await fs
        .access(seeded.launchedMarker)
        .then(() => true)
        .catch(() => false);
      if (launched) break;
      await delay(500);
    }
    check(
      "Play launches the seeded executable",
      launched,
      launched
        ? "fixture marker written"
        : `no marker after 15s (${launchGame})`
    );
    await delay(2500);
    await cdp.evaluate("location.hash = '#/library'");
    await delay(1500);

    // 8. Extensions page.
    step("extensions");
    // Navigate from the app's own sidebar so the active marker is the one a
    // person would see, instead of a hash jump that skips it.
    await cdp.evaluate(clickButtonByText("Settings"));
    await cdp.waitFor(
      "location.hash.startsWith('#/settings')",
      "settings route",
      10_000
    );
    await delay(1500);
    const globalActive = await cdp.evaluate(
      "[...document.querySelectorAll('.sidebar__menu-item--active')].map((b) => b.innerText.trim())"
    );
    check(
      "Global sidebar marks Settings active after navigating there",
      globalActive.includes("Settings"),
      globalActive.join(" | ") || "no active item"
    );
    await cdp.evaluate(clickButtonByText("Extensions"));
    await delay(2000);
    const extensions = await cdp.evaluate(`({
    heading: document.querySelector('.settings__panel h2, .settings__panel h1')?.innerText ?? null,
    text: document.querySelector('.settings__panel')?.innerText?.replace(/\\s+/g, ' ').slice(0, 400) ?? null,
    controls: [...document.querySelectorAll('button')].filter((b) => /install|browse|add|refresh/i.test(b.innerText)).length,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  })`);
    check(
      "Extensions section renders its own panel",
      /extensions/i.test(extensions.heading ?? "") && extensions.controls > 0,
      `heading=${extensions.heading}, controls=${extensions.controls}`
    );
    check(
      "Extensions section has no horizontal overflow",
      extensions.overflowX <= 0,
      `overflow ${extensions.overflowX}px`
    );
    await shot("06-extensions");

    // The Extensions entry is a settings tab with its own sidebar item; its
    // deep link must keep that item highlighted.
    await cdp.evaluate("location.hash = '#/settings?tab=plugins'");
    await delay(2500);
    const pluginsDeepLink = await cdp.evaluate(`({
      active: [...document.querySelectorAll('.sidebar__menu-item--active')].map((b) => b.innerText.trim()),
      heading: document.querySelector('.settings__panel h2, .settings__panel h1')?.innerText?.trim() ?? '',
    })`);
    check(
      "A ?tab=plugins deep link highlights Extensions",
      pluginsDeepLink.active.includes("Extensions") &&
        /extensions/i.test(pluginsDeepLink.heading),
      `${pluginsDeepLink.active.join(" | ") || "no active item"} / ${pluginsDeepLink.heading}`
    );

    // 8b. Integrations entry points, signed out.
    step("integrations");
    await cdp.evaluate(clickButtonByText("Integrations"));
    await delay(2500);
    const integrations = await cdp.evaluate(`({
    text: document.querySelector('.settings__panel')?.innerText?.replace(/\\s+/g, ' ').slice(0, 1500) ?? '',
    gog: Boolean(document.querySelector('.gog-account')),
    itch: [...document.querySelectorAll('.settings__panel h3')].some((h) => /itch/i.test(h.innerText)),
    actions: [...document.querySelectorAll('.settings__panel button')].filter((b) => /sign in|connect|link/i.test(b.innerText)).length,
  })`);
    // The list is long: scroll the GOG card into view so the shot shows the
    // store entry points, not just Steam.
    await cdp.evaluate(
      "document.querySelector('.gog-account')?.scrollIntoView({ block: 'center' })"
    );
    await delay(600);
    check(
      "Integrations offers the GOG, itch.io and Steam entry points signed out",
      integrations.gog &&
        integrations.itch &&
        /GOG/i.test(integrations.text) &&
        /Steam/i.test(integrations.text) &&
        integrations.actions > 0,
      `gog=${integrations.gog}, itch=${integrations.itch}, actions=${integrations.actions}`
    );
    await shot("12-integrations");

    // 8c. Downloads page with nothing queued.
    step("downloads");
    await cdp.evaluate("location.hash = '#/downloads'");
    await delay(2500);
    const downloads = await cdp.evaluate(`({
    empty: Boolean(document.querySelector('.downloads__no-downloads')),
    text: document.querySelector('.downloads__no-downloads')?.innerText?.replace(/\\s+/g, ' ').trim() ?? '',
    spinners: document.querySelectorAll('.downloads [class*=skeleton]').length,
  })`);
    check(
      "Downloads shows its empty state, not a blank panel",
      downloads.empty && downloads.spinners === 0,
      downloads.text.slice(0, 120) || "no empty state"
    );
    await shot("13-downloads");

    // 8d. Leaderboards page, signed out.
    step("leaderboards");
    await cdp.evaluate("location.hash = '#/leaderboards'");
    await delay(3000);
    const leaderboards = await cdp.evaluate(`({
    hash: location.hash,
    heading: document.querySelector('.leaderboards__heading')?.innerText?.trim() ?? '',
    hasBody: Boolean(document.querySelector('.leaderboards__body')),
    text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 200),
  })`);
    check(
      "Leaderboards renders its own page",
      leaderboards.hash.startsWith("#/leaderboards") &&
        leaderboards.heading.length > 0 &&
        leaderboards.hasBody,
      `${leaderboards.heading} / ${leaderboards.text.slice(0, 80)}`
    );
    await shot("14-leaderboards");

    // 9. Save sync. The downloads step left the settings page, so come back
    // through the app's own sidebar.
    step("save sync");
    await cdp.evaluate(clickButtonByText("Settings"));
    await cdp.waitFor(
      "location.hash.startsWith('#/settings')",
      "settings route",
      10_000
    );
    await delay(1500);
    const saveSyncEntry = await cdp.evaluate(
      "[...document.querySelectorAll('.settings__sidebar-button')].some((b) => b.innerText.trim() === 'Save sync')"
    );
    if (saveSyncShipped) {
      check(
        "Settings lists Save sync beside Extensions",
        saveSyncEntry,
        String(saveSyncEntry)
      );
      await cdp.evaluate(clickButtonByText("Save sync"));
      await delay(3000);
      const saveSyncActive = await cdp.evaluate(
        "[...document.querySelectorAll('.sidebar__menu-item--active')].map((b) => b.innerText.trim())"
      );
      check(
        "Global sidebar follows the Settings section on screen",
        saveSyncActive.includes("Settings") &&
          !saveSyncActive.includes("Integrations"),
        saveSyncActive.join(" | ") || "no active item"
      );
      const saveSync = await cdp.evaluate(`({
      body: document.querySelector('.settings-context-save-sync')?.innerText?.replace(/\\s+/g, ' ').slice(0, 700) ?? '',
      folder: document.querySelector('.settings-context-save-sync__folder')?.innerText?.replace(/\\s+/g, ' ').trim() ?? '',
      headings: [...document.querySelectorAll('.settings__panel h2, .settings__panel h3, .settings-context-save-sync h3')].map((h) => h.innerText.trim()),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    })`);
      check(
        "Save sync panel renders",
        saveSync.body.length > 200,
        saveSync.body.slice(0, 120)
      );
      if (unreachableFolder) {
        check(
          "Save sync shows an unreachable folder as unavailable",
          /Unavailable/.test(saveSync.folder) &&
            saveSync.folder.includes(seeded.saveFolder),
          saveSync.folder || "folder row missing"
        );
      } else {
        check(
          "Save sync shows the seeded folder as reachable",
          /Reachable/.test(saveSync.folder) &&
            saveSync.folder.includes(seeded.saveFolder),
          saveSync.folder || "folder row missing"
        );
      }
      const saveSyncHeadings = saveSync.headings.filter(
        (heading) => heading.toLowerCase() === "save sync"
      );
      check(
        "The Save sync page names its section only once",
        saveSyncHeadings.length === 1,
        saveSync.headings.join(" | ")
      );
      check(
        "Save sync section has no horizontal overflow",
        saveSync.overflowX <= 0,
        `overflow ${saveSync.overflowX}px`
      );
      if (unreachableFolder) {
        const broken = await cdp.evaluate(`({
        badge: document.querySelector('.settings-context-save-sync__folder .settings-context-save-sync__badge')?.innerText?.trim() ?? null,
        warning: [...document.querySelectorAll('.settings-context-save-sync__warning')]
          .map((el) => el.innerText.replace(/\\s+/g, ' ').trim())
          .join(' | '),
      })`);
        check(
          "An unreachable save folder is reported honestly",
          /Unavailable/i.test(broken.badge ?? "") &&
            /unreachable right now/i.test(broken.warning),
          `badge=${broken.badge}, warning=${broken.warning.slice(0, 120)}`
        );
      } else {
        const testLocation = `(async () => {
        const button = [...document.querySelectorAll('button')].find((b) => /test this location/i.test(b.innerText));
        if (!button) return { clicked: false };
        button.click();
        await new Promise((r) => setTimeout(r, 3000));
        return {
          clicked: true,
          saved: document.querySelector('.settings-context-save-sync__saved')?.innerText?.trim() ?? null,
          error: document.querySelector('.settings-context-save-sync__error')?.innerText?.trim() ?? null,
        };
      })()`;
        const firstTest = await cdp.evaluate(testLocation);
        check(
          "Save sync writes a probe and reads it back",
          firstTest.clicked && Boolean(firstTest.saved) && !firstTest.error,
          JSON.stringify(firstTest).slice(0, 160)
        );
        const secondTest = await cdp.evaluate(testLocation);
        check(
          "A second save sync pass succeeds on the same folder",
          secondTest.clicked && Boolean(secondTest.saved) && !secondTest.error,
          JSON.stringify(secondTest).slice(0, 160)
        );
      }
      await cdp.evaluate("location.reload()");
      await delay(6000);
      const afterReload = await cdp.evaluate(`({
      active: [...document.querySelectorAll('.sidebar__menu-item--active')].map((b) => b.innerText.trim()),
      body: document.querySelector('.settings-context-save-sync')?.innerText?.slice(0, 200) ?? '',
    })`);
      check(
        "The chosen settings section survives a reload",
        /Personal save backups/.test(afterReload.body) &&
          afterReload.active.includes("Settings"),
        afterReload.active.join(" | ") || "no active item"
      );
      await shot("07-save-sync");
    } else {
      check(
        "GNF_SAVE_SYNC=0 hides the Save sync entry",
        !saveSyncEntry,
        `entry present: ${saveSyncEntry}`
      );
      const sections = await cdp.evaluate(
        "[...document.querySelectorAll('.settings__sidebar-button')].map((b) => b.innerText.trim())"
      );
      check(
        "GNF_SAVE_SYNC=0 leaves the other sections",
        sections.includes("Extensions") && sections.includes("General"),
        sections.join(" | ")
      );
      const saveSyncIpc = await cdp.evaluate(`window.electron
      .getSaveSyncDashboard()
      .then(() => 'resolved')
      .catch((error) => String(error?.message ?? error))`);
      check(
        "GNF_SAVE_SYNC=0 leaves no save-sync handler behind",
        /No handler registered|not a function|undefined/i.test(saveSyncIpc),
        String(saveSyncIpc).slice(0, 140)
      );
      await shot("07-settings-no-save-sync");
    }

    // 10. Appearance / themes.
    step("appearance");
    await cdp.evaluate(clickButtonByText("General"));
    await delay(2000);
    const appearance = await cdp.evaluate(`({
    text: document.querySelector('.settings__panel')?.innerText?.replace(/\\s+/g, ' ').slice(0, 900) ?? '',
    themeText: document.querySelector('.settings-appearance__themes')?.innerText?.replace(/\\s+/g, ' ').trim().slice(0, 400) ?? '',
  })`);
    check(
      "Empty theme library explains itself",
      /don't have any themes yet|no themes/i.test(appearance.themeText),
      appearance.text.slice(0, 120)
    );
    await shot("08-settings-general");

    // 11. Minimum window size.
    step("resize");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1024,
      height: 600,
      deviceScaleFactor: scale,
      mobile: false,
    });
    await delay(1500);
    const resized = await cdp.evaluate(`(() => {
    const input = [...document.querySelectorAll('input')].find((element) => /filter/i.test(element.placeholder ?? ''));
    const profile = document.querySelector('.sidebar-profile__button');
    const inputBox = input?.getBoundingClientRect();
    const profileBox = profile?.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped: [...document.querySelectorAll('.sidebar__menu-item-button, .settings__sidebar-button')].filter((b) => b.getBoundingClientRect().right > innerWidth + 1).length,
      inputHeight: inputBox ? Math.round(inputBox.height) : null,
      inputProfileOverlap: inputBox && profileBox ? Math.max(0, Math.round(inputBox.bottom - profileBox.top)) : null,
      gameListHeight: Math.round(document.querySelector('.sidebar__game-list')?.getBoundingClientRect().height ?? 0),
    };
  })()`);
    check(
      "Minimum-size window has no horizontal overflow",
      resized.overflowX <= 0,
      `overflow ${resized.overflowX}px`
    );
    check(
      "Sidebar filter field is not covered by the profile row at minimum size",
      resized.inputHeight === null ||
        (resized.inputHeight >= 24 && (resized.inputProfileOverlap ?? 0) <= 0),
      `input height=${resized.inputHeight}px, overlap=${resized.inputProfileOverlap}px`
    );
    check(
      "Sidebar keeps room for a few library rows at minimum size",
      resized.gameListHeight >= 40,
      `game list ${resized.gameListHeight}px`
    );
    check(
      "Sidebar stays inside the viewport at minimum size",
      resized.clipped === 0,
      `${resized.clipped} clipped item(s)`
    );
    await shot("09-min-window");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: scale,
      mobile: false,
    });

    // 12. Offline behaviour.
    step("offline");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    // Reload so the content on screen was fetched while offline, not cached
    // from before the network was cut.
    await cdp.evaluate("location.hash = '#/'");
    await delay(1500);
    await cdp.evaluate("location.reload()");
    await delay(7000);
    const offline = await cdp.evaluate(`({
    error: document.querySelector('.home__error')?.innerText?.replace(/\\s+/g, ' ').slice(0, 160) ?? null,
    cards: document.querySelectorAll('.home__cards .game-card').length,
    spinners: document.querySelectorAll('[class*=skeleton]').length,
  })`);
    check(
      "Home answers offline with an error or cached cards, never an endless spinner",
      offline.spinners === 0 && (Boolean(offline.error) || offline.cards > 0),
      offline.error
        ? `error: ${offline.error.slice(0, 100)}`
        : `${offline.cards} cached card(s), 0 skeleton(s)`
    );
    await shot("10-offline-home");
    await cdp.evaluate("location.hash = '#/library'");
    await delay(2000);
    const libraryOffline = await cdp.evaluate(cardCount);
    check(
      "Seeded library still renders its cards offline",
      Number(libraryOffline) >= 3,
      `${libraryOffline} card(s) offline`
    );
    await shot("11-offline-library");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }

  // 13. Renderer health.
  step("renderer health");
  const exceptions = cdp.events
    .filter((event) => event.method === "Runtime.exceptionThrown")
    .map(
      (event) =>
        event.params?.exceptionDetails?.exception?.description ??
        event.params?.exceptionDetails?.text
    )
    .filter(Boolean);
  check(
    "No uncaught renderer exceptions during the run",
    exceptions.length === 0,
    exceptions.slice(0, 2).join(" | ")
  );
} catch (error) {
  check("Matrix completed without a harness crash", false, error.message);
  console.error(error.stack);
} finally {
  try {
    ws?.close();
  } catch {
    // the socket may already be gone after the app was killed
  }
  spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
    stdio: "ignore",
    windowsHide: true,
  });
  await delay(800);
  if (!keepProfile) {
    await fs.rm(profile, { recursive: true, force: true }).catch(() => {});
  } else {
    console.log(`profile kept at ${profile}`);
  }
}

const summary = {
  scale,
  mode: emptyLibrary
    ? "empty-library"
    : unreachableFolder
      ? "unreachable-folder"
      : saveSyncShipped
        ? "default"
        : "save-sync-off",
  saveSyncShipped,
  when: new Date().toISOString(),
  results,
  shots,
  failed: results.filter((r) => !r.ok).length,
  appOutputTail: appOutput.split("\n").slice(-20).join("\n"),
};
const resultFile = path.resolve(
  root,
  argValue("--report", `docs/screenshots/qa-2026-12-08/matrix-${scaleTag}.json`)
);
await fs.mkdir(path.dirname(resultFile), { recursive: true });
await fs.writeFile(resultFile, JSON.stringify(summary, null, 2));
console.log(
  `\n[${scaleTag}] ${results.length - summary.failed}/${results.length} checks passed; shots: ${shots.join(", ")}`
);
if (summary.failed > 0) process.exitCode = 1;
