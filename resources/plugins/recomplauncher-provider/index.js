/* global hydra */
"use strict";

const CATALOG_ORIGIN = "https://recomplauncher.com";
const CATALOG_URL = `${CATALOG_ORIGIN}/pc-catalog-web.json`;
const INSTALLED_PREFIX = "recomplauncher-";
const MAX_APPS = 10_000;
const artworkHosts = new Set([
  "recomplauncher.com",
  "www.recomplauncher.com",
  "recompstore.com",
  "www.recompstore.com",
]);

function text(value, maxLength = 500) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function catalogueId(value) {
  return typeof value === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(value)
    ? value
    : null;
}

function artwork(value) {
  // Plugins run in a primitive-only VM; the host URL constructor is not
  // available. Accept only absolute HTTPS artwork on an official hostname
  // or root-relative media paths; the host validates URLs again on import.
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    /[\\\s]/.test(value) ||
    [...value].some((character) => character.charCodeAt(0) < 32)
  )
    return null;
  if (value.startsWith("/") && !value.startsWith("//")) {
    return `${CATALOG_ORIGIN}${value}`;
  }
  const match = /^https:\/\/([A-Za-z0-9.-]+)(?:[/?#]|$)/i.exec(value);
  return match && artworkHosts.has(match[1].toLowerCase()) ? value : null;
}

function installationFields(game) {
  if (!game) return {};
  return {
    installed: true,
    legacyObjectId: game.objectId,
    executablePath: text(game.executablePath, 4096),
    installFolder: text(game.installFolder, 4096),
    installedSizeInBytes:
      typeof game.installedSizeInBytes === "number" &&
      Number.isFinite(game.installedSizeInBytes) &&
      game.installedSizeInBytes >= 0
        ? game.installedSizeInBytes
        : null,
  };
}

async function installedGames() {
  const settings = await hydra.settings.get();
  const libraryPath =
    typeof settings?.libraryPath === "string"
      ? settings.libraryPath.trim()
      : "";
  const library = await hydra.integrations.recomplauncher.library(
    libraryPath ? { libraryPath } : {}
  );
  const entries = library?.games;
  if (!Array.isArray(entries)) {
    throw new Error("recomplauncher/invalid-library");
  }
  const games = [];
  let skipped =
    Number.isSafeInteger(library.skipped) && library.skipped > 0
      ? library.skipped
      : 0;
  for (const game of entries) {
    if (typeof game?.objectId !== "string" || !text(game.title, 200)) {
      skipped += 1;
      continue;
    }
    games.push({
      objectId: game.objectId,
      legacyObjectId: game.objectId,
      title: text(game.title, 200),
      executablePath: text(game.executablePath, 4096),
      installFolder: text(game.installFolder, 4096),
      installed: true,
      coverImageUrl: artwork(game.coverImageUrl),
      iconUrl: artwork(game.iconUrl),
      description: text(game.description, 2000),
      developers: Array.isArray(game.developers) ? game.developers : [],
      tags: Array.isArray(game.tags) ? game.tags : [],
    });
  }
  return { games, skipped };
}

async function readCatalog() {
  const response = await hydra.http.fetch(CATALOG_URL, {
    headers: { accept: "application/json" },
  });
  if (response.status !== 200 || typeof response.body !== "string") {
    throw new Error(`recomplauncher/catalogue-unavailable-${response.status}`);
  }
  let catalog;
  try {
    catalog = JSON.parse(response.body);
  } catch {
    throw new Error("recomplauncher/invalid-catalogue");
  }
  if (!Array.isArray(catalog?.apps)) {
    throw new Error("recomplauncher/invalid-catalogue");
  }
  if (catalog.apps.length > MAX_APPS) {
    throw new Error("recomplauncher/catalogue-too-large");
  }
  return catalog.apps;
}

async function catalogueGames(installed, skippedInstalled) {
  const apps = await readCatalog();
  const games = [];
  let skipped = skippedInstalled;
  const installedById = new Map(installed.map((game) => [game.objectId, game]));
  await hydra.provider.reportProgress({
    phase: "metadata",
    processed: 0,
    total: apps.length,
  });
  for (const app of apps) {
    const id = catalogueId(app?.id);
    const title = text(app?.game) ?? text(app?.name, 200);
    if (!id || !title) {
      skipped += 1;
      continue;
    }
    const objectId = `${INSTALLED_PREFIX}${id}`;
    games.push({
      objectId,
      title,
      iconUrl: artwork(app.project_icon) ?? artwork(app.icon),
      coverImageUrl:
        artwork(app.project_cover) ??
        artwork(app.cover) ??
        artwork(app.project_grid),
      description: text(app.blurb, 2000),
      developers: text(app.author, 200) ? [text(app.author, 200)] : [],
      tags: Array.isArray(app.tags)
        ? app.tags.filter((tag) => text(tag, 48)).slice(0, 20)
        : [],
      ...installationFields(installedById.get(objectId)),
    });
  }
  await hydra.provider.reportProgress({
    phase: "metadata",
    processed: apps.length,
    total: apps.length,
  });
  return { games, skipped };
}

async function enumerate(context) {
  if (context?.mode !== "catalogue") {
    return installedGames();
  }
  const installed = await installedGames().catch(() => ({
    games: [],
    skipped: 0,
  }));
  return catalogueGames(installed.games, installed.skipped);
}

async function launch(context) {
  const executablePath = context?.executablePath;
  if (typeof executablePath !== "string" || executablePath.length === 0) {
    return {
      kind: "message",
      message:
        "This RecompLauncher game is installed but has no launch executable. Link one from the game options.",
    };
  }
  return { kind: "launch", executablePath };
}

hydra.registerProvider({
  id: "gg.gamesnotfound.recomplauncher.library",
  enumerate,
  launch,
});
