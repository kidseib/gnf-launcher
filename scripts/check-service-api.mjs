#!/usr/bin/env node

/**
 * Signed-out service smoke test.
 *
 * Uses only public, unauthenticated endpoints. It does not add a real download
 * source: the source-validation check deliberately sends an unreachable URL
 * and asserts the service returns a structured validation error, which is what
 * the Settings dialog now displays instead of a generic failure.
 *
 * Set SMOKE_DOWNLOAD_SOURCE_URL to a lawful JSON fixture if you want to verify
 * the success path too.
 */
const API_URL = (
  process.env.MAIN_VITE_API_URL?.trim() ||
  "https://hydra-api-us-east-1.losbroxas.org"
).replace(/\/+$/, "");

const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? 25_000);
const retries = Number(process.env.SMOKE_RETRIES ?? 4);
const retryDelayMs = Number(process.env.SMOKE_RETRY_DELAY_MS ?? 45_000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const requestOnce = async (path, init = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });
    const text = await response.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
};

// The public service occasionally returns retryable 5xx responses (for example
// a 504 while its catalogue cache is rebuilding). A transient outage must not
// block packaging forever, but the check still fails if the service stays down.
const request = async (path, init = {}) => {
  let result;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      result = await requestOnce(path, init);
    } catch (error) {
      result = { status: 0, body: { message: String(error) } };
    }
    const retryable =
      result.status === 0 || result.status === 429 || result.status >= 500;
    if (!retryable || attempt === retries) return result;
    const retryAfter = Number(result.body?.retry_after);
    const delay = Number.isFinite(retryAfter)
      ? Math.min(Math.max(retryAfter * 1000, retryDelayMs), 120_000)
      : retryDelayMs;
    console.error(
      `retry ${attempt}/${retries} for ${path} after status ${result.status} in ${delay}ms`
    );
    await sleep(delay);
  }
  return result;
};

const failures = [];
const check = (name, condition, detail) => {
  if (condition) {
    console.log(`ok   ${name}`);
    return;
  }
  failures.push(`${name}: ${detail}`);
  console.error(`FAIL ${name}: ${detail}`);
};

const main = async () => {
  console.log(`Service API: ${API_URL}`);

  const hot = await request("/catalogue/hot?take=5&skip=0");
  check(
    "GET /catalogue/hot",
    hot.status === 200 && Array.isArray(hot.body) && hot.body.length > 0,
    `status=${hot.status} body=${JSON.stringify(hot.body).slice(0, 200)}`
  );

  const genres = await request("/catalogue/steam/genres");
  check(
    "GET /catalogue/steam/genres",
    genres.status === 200 &&
      Array.isArray(genres.body) &&
      genres.body.length > 0,
    `status=${genres.status}`
  );

  const tags = await request("/catalogue/steam/tags");
  check(
    "GET /catalogue/steam/tags",
    tags.status === 200 &&
      tags.body &&
      typeof tags.body === "object" &&
      !Array.isArray(tags.body) &&
      Object.keys(tags.body).length > 0,
    `status=${tags.status}`
  );

  const publishers = await request("/catalogue/steam/publishers");
  check(
    "GET /catalogue/steam/publishers",
    publishers.status === 200 &&
      Array.isArray(publishers.body) &&
      publishers.body.length > 0,
    `status=${publishers.status}`
  );

  const search = await request("/catalogue/search", {
    method: "POST",
    body: JSON.stringify({
      title: "",
      sortBy: "popularity",
      sortOrder: "desc",
      downloadSourceFingerprints: [],
      tags: [],
      publishers: [],
      genres: [],
      developers: [],
      protondbSupportBadges: [],
      deckCompatibility: [],
      platforms: [],
      take: 5,
      skip: 0,
      downloadSourceIds: [],
    }),
  });
  check(
    "POST /catalogue/search",
    search.status === 200 &&
      Array.isArray(search.body?.edges) &&
      search.body.edges.length > 0 &&
      Number.isFinite(search.body.count),
    `status=${search.status} body=${JSON.stringify(search.body).slice(0, 200)}`
  );

  const gameId = Array.isArray(hot.body) ? hot.body[0]?.objectId : null;
  if (gameId) {
    const assets = await request(`/games/steam/${gameId}/assets`);
    check(
      `GET /games/steam/${gameId}/assets`,
      assets.status === 200 &&
        assets.body &&
        typeof assets.body === "object" &&
        Boolean(assets.body.libraryImageUrl || assets.body.coverImageUrl),
      `status=${assets.status} body=${JSON.stringify(assets.body).slice(0, 200)}`
    );
  }

  const invalidSource = await request("/download-sources", {
    method: "POST",
    body: JSON.stringify({ url: "https://example.com/not-a-source.json" }),
  });
  check(
    "POST /download-sources rejects an unreachable source",
    invalidSource.status >= 400 &&
      invalidSource.status < 500 &&
      typeof invalidSource.body?.message === "string",
    `status=${invalidSource.status} body=${JSON.stringify(invalidSource.body)}`
  );

  const fixtureUrl = process.env.SMOKE_DOWNLOAD_SOURCE_URL?.trim();
  if (fixtureUrl) {
    const source = await request("/download-sources", {
      method: "POST",
      body: JSON.stringify({ url: fixtureUrl }),
    });
    check(
      "POST /download-sources accepts the lawful fixture",
      source.status >= 200 &&
        source.status < 300 &&
        typeof source.body?.id === "string" &&
        typeof source.body?.name === "string",
      `status=${source.status} body=${JSON.stringify(source.body).slice(0, 200)}`
    );
  } else {
    console.log(
      "skip POST /download-sources success path (SMOKE_DOWNLOAD_SOURCE_URL not set)"
    );
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} service check(s) failed.`);
    process.exit(1);
  }

  console.log("\nAll service checks passed.");
};

main().catch((error) => {
  console.error("Service check crashed:", error);
  process.exit(1);
});
