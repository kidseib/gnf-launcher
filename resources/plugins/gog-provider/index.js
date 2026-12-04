"use strict";

const LIBRARY_ORIGIN = "https://galaxy-library.gog.com";
const PRODUCTS_ORIGIN = "https://api.gog.com";
const PLUGIN_ID = "gg.gamesnotfound.gog";
const PROVIDER_ID = "gg.gamesnotfound.gog.library";
const OBJECT_PREFIX = `${PLUGIN_ID}_${PROVIDER_ID}_`;
const METADATA_CONCURRENCY = 6;
const MAX_PAGES = 200;
const MAX_PRODUCTS = 20_000;
const METADATA_TTL = 15 * 60 * 1000;
const metadataCache = new Map();

function numericId(value) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text = String(value);
  return /^[1-9]\d{0,19}$/.test(text) ? text : null;
}

async function readSession() {
  const stored = await hydra.credentials.get("gog-session");
  if (!stored)
    throw new Error("Enter an authorized GOG account session first.");
  let session;
  try {
    session = JSON.parse(stored);
  } catch {
    throw new Error("Enter JSON containing access_token and user_id.");
  }
  const userId = numericId(session?.user_id);
  const token = session?.access_token;
  if (
    !userId ||
    typeof token !== "string" ||
    !/^[\x21-\x7e]{16,4096}$/.test(token)
  ) {
    throw new Error(
      "The GOG session must contain a valid user_id and access_token."
    );
  }
  return { userId, token };
}

async function fetchJson(url, token) {
  const headers = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await hydra.http.fetch(url, { headers });
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      "GOG refused this account session. Renew it in your GOG client."
    );
  }
  if (response.status === 429) {
    throw new Error("GOG is limiting requests. Wait a moment and try again.");
  }
  if (response.status === 404) return null;
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`GOG returned HTTP ${response.status}. Try again later.`);
  }
  try {
    return JSON.parse(response.body);
  } catch {
    throw new Error("GOG returned an unreadable response.");
  }
}

async function ownedProductIds({ userId, token }) {
  const ids = new Set();
  const seenCursors = new Set();
  let cursor;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = cursor ? `?page_token=${encodeURIComponent(cursor)}` : "";
    const library = await fetchJson(
      `${LIBRARY_ORIGIN}/users/${userId}/releases${query}`,
      token
    );
    if (!Array.isArray(library?.items)) {
      throw new Error(
        "GOG did not return an owned game catalogue for this account."
      );
    }
    for (const item of library.items) {
      if (item?.platform_id !== "gog") continue;
      const id = numericId(item.external_id);
      if (id) ids.add(id);
    }
    if (ids.size > MAX_PRODUCTS)
      throw new Error("This GOG library exceeds the launcher import limit.");
    await hydra.provider.reportProgress({
      phase: "enumerating",
      processed: ids.size,
      total: null,
    });
    cursor = library.next_page_token;
    if (cursor == null || cursor === "") return Array.from(ids);
    if (
      typeof cursor !== "string" ||
      cursor.length > 1024 ||
      seenCursors.has(cursor)
    ) {
      throw new Error("GOG returned an invalid catalogue cursor.");
    }
    seenCursors.add(cursor);
  }
  throw new Error("GOG did not finish returning the owned catalogue.");
}

function artwork(value) {
  if (typeof value !== "string") return null;
  const match =
    /^(?:https:)?\/\/(images(?:-[0-9]+)?\.gog-statics\.com\/[^\s?#]+)$/.exec(
      value
    );
  return match ? `https://${match[1]}` : null;
}

async function getProduct(id) {
  const cached = metadataCache.get(id);
  if (cached && Date.now() - cached.time < METADATA_TTL) return cached.game;
  const product = await fetchJson(`${PRODUCTS_ORIGIN}/products/${id}`);
  if (
    !product ||
    numericId(product.id) !== id ||
    typeof product.title !== "string" ||
    !product.title.trim()
  )
    return null;
  const game = {
    objectId: `gog-${id}`,
    title: product.title.trim().slice(0, 500),
    iconUrl: artwork(product.images?.sidebarIcon ?? product.images?.icon),
    coverImageUrl: artwork(product.images?.background),
  };
  if (metadataCache.size >= 2_000)
    metadataCache.delete(metadataCache.keys().next().value);
  metadataCache.set(id, { game, time: Date.now() });
  return game;
}

async function installedGames() {
  let library;
  try {
    library = await hydra.library.list();
  } catch {
    return new Map();
  }
  if (!Array.isArray(library)) return new Map();
  const installed = new Map();
  for (const game of library) {
    if (game?.shop !== "custom" || typeof game.objectId !== "string") {
      continue;
    }
    if (!game.objectId.startsWith(OBJECT_PREFIX)) continue;
    const objectId = game.objectId.slice(OBJECT_PREFIX.length);
    installed.set(objectId, game);
  }
  return installed;
}

function installationFields(installed) {
  if (!installed) return {};
  const executablePath =
    typeof installed.executablePath === "string" &&
    installed.executablePath.length > 0
      ? installed.executablePath
      : null;
  return {
    installed: true,
    executablePath,
    installFolder:
      typeof installed.installFolderPath === "string" &&
      installed.installFolderPath.length > 0
        ? installed.installFolderPath
        : null,
    installedSizeInBytes:
      typeof installed.installedSizeInBytes === "number" &&
      Number.isFinite(installed.installedSizeInBytes) &&
      installed.installedSizeInBytes >= 0
        ? installed.installedSizeInBytes
        : null,
  };
}

async function enumerate() {
  const ids = await ownedProductIds(await readSession());
  const installed = await installedGames();
  const games = [];
  let skipped = 0;
  await hydra.provider.reportProgress({
    phase: "metadata",
    processed: 0,
    total: ids.length,
  });
  for (let offset = 0; offset < ids.length; offset += METADATA_CONCURRENCY) {
    const batch = ids.slice(offset, offset + METADATA_CONCURRENCY);
    const products = await Promise.all(batch.map(getProduct));
    for (const product of products) {
      if (product) {
        games.push({
          ...product,
          ...installationFields(installed.get(product.objectId)),
        });
      } else skipped += 1;
    }
    await hydra.provider.reportProgress({
      phase: "metadata",
      processed: offset + batch.length,
      total: ids.length,
    });
  }
  return { games, skipped };
}

async function launch(context) {
  const executablePath = context?.executablePath;
  if (typeof executablePath !== "string" || executablePath.length === 0) {
    return {
      kind: "message",
      message:
        "This GOG game is installed but has no launch executable. Link one from the game options.",
    };
  }
  return { kind: "launch", executablePath };
}

hydra.registerProvider({
  id: PROVIDER_ID,
  enumerate,
  launch,
});
