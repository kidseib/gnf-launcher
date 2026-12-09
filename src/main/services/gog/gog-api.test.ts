import assert from "node:assert/strict";
import test from "node:test";

import {
  GOG_CLIENT_ID,
  GOG_REDIRECT_URI,
  buildGogAuthUrl,
  describeGogError,
  exchangeGogCode,
  fetchGogAccount,
  fetchGogOwnedGames,
  parseGogCode,
  refreshGogTokens,
  resolveGogEndpoints,
  resolveGogInstaller,
  selectGogInstaller,
  type GogFetchJson,
} from "./gog-api.js";

const ENDPOINTS = resolveGogEndpoints({});

const json = (body: unknown, status = 200) => ({
  status,
  body: typeof body === "string" ? body : JSON.stringify(body),
});

const fakeFetch =
  (routes: Array<[RegExp, () => ReturnType<typeof json>]>): GogFetchJson =>
  async (url) => {
    for (const [pattern, respond] of routes) {
      if (pattern.test(url)) return respond();
    }
    throw Object.assign(new Error("no route"), { code: "ENOTFOUND" });
  };

test("the auth URL carries GOG's client id and the registered redirect", () => {
  const url = new URL(buildGogAuthUrl(ENDPOINTS));
  assert.equal(url.origin, "https://auth.gog.com");
  assert.equal(url.pathname, "/auth");
  assert.equal(url.searchParams.get("client_id"), GOG_CLIENT_ID);
  assert.equal(url.searchParams.get("redirect_uri"), GOG_REDIRECT_URI);
  assert.equal(url.searchParams.get("response_type"), "code");
});

test("a fixture base replaces every GOG origin and nothing else", () => {
  const fixture = resolveGogEndpoints({
    GNF_GOG_FIXTURE_BASE: "http://127.0.0.1:8123/",
  });
  assert.deepEqual(fixture, {
    auth: "http://127.0.0.1:8123",
    embed: "http://127.0.0.1:8123",
    api: "http://127.0.0.1:8123",
    library: "http://127.0.0.1:8123",
    users: "http://127.0.0.1:8123",
  });
  assert.equal(
    resolveGogEndpoints({}).embed,
    "https://embed.gog.com",
    "a normal launch keeps the real origins"
  );
});

test("the sign-in code is accepted bare, from a URL or from pasted JSON", () => {
  const code = "AbCdEf0123456789_-";
  assert.equal(parseGogCode(`  ${code}  `), code);
  assert.equal(parseGogCode(`${GOG_REDIRECT_URI}&code=${code}`), code);
  assert.equal(parseGogCode(JSON.stringify({ code })), code);
  assert.throws(() => parseGogCode("not a code"), /not accepted/);
  assert.throws(() => parseGogCode("   "), /not accepted/);
});

test("exchanging the code stores tokens and an expiry, never a raw body", async () => {
  const fetchJson = fakeFetch([
    [
      /\/token\?/,
      () =>
        json({
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          user_id: "42",
        }),
    ],
  ]);
  const tokens = await exchangeGogCode({
    code: "AbCdEf0123456789",
    fetchJson,
    endpoints: ENDPOINTS,
  });
  assert.equal(tokens.accessToken, "access-1");
  assert.equal(tokens.refreshToken, "refresh-1");
  assert.equal(tokens.userId, "42");
  assert.ok(Date.parse(tokens.expiresAt ?? "") > Date.now());
});

test("a rejected code reads as an actionable sentence, not an HTTP status", async () => {
  const fetchJson = fakeFetch([[/\/token\?/, () => json({}, 400)]]);
  await assert.rejects(
    exchangeGogCode({
      code: "AbCdEf0123456789",
      fetchJson,
      endpoints: ENDPOINTS,
    }),
    (error: Error) => {
      assert.match(error.message, /not accepted or has already been used/);
      assert.match(error.message, /Start the sign-in again/);
      assert.doesNotMatch(error.message, /\b400\b/);
      return true;
    }
  );
});

test("GOG's invalid_grant on an already-used code is a retry, not an outage", async () => {
  const fetchJson = fakeFetch([
    [
      /\/token\?/,
      () =>
        json(
          { error: "invalid_grant", error_description: "Code already used" },
          400
        ),
    ],
  ]);
  await assert.rejects(
    exchangeGogCode({
      code: "AbCdEf0123456789",
      fetchJson,
      endpoints: ENDPOINTS,
    }),
    (error: Error & { code?: string }) => {
      assert.equal(error.code, "gog/bad-code");
      assert.match(error.message, /Start the sign-in again/);
      assert.doesNotMatch(error.message, /invalid_grant|Code already used/);
      return true;
    }
  );
});

test("a token endpoint that rejects the request is not reported as offline", async () => {
  await assert.rejects(
    exchangeGogCode({
      code: "AbCdEf0123456789",
      fetchJson: fakeFetch([[/\/token\?/, () => json({}, 401)]]),
      endpoints: ENDPOINTS,
    }),
    /not accepted or has already been used/
  );
  await assert.rejects(
    exchangeGogCode({
      code: "AbCdEf0123456789",
      fetchJson: fakeFetch([[/\/token\?/, () => json({}, 503)]]),
      endpoints: ENDPOINTS,
    }),
    /could not be reached/,
    "a GOG outage stays distinct from a bad code"
  );
});

test("only a rejected refresh signs the account out; an outage does not", async () => {
  await assert.rejects(
    refreshGogTokens({
      refreshToken: "refresh-1",
      fetchJson: fakeFetch([[/\/token\?/, () => json({}, 400)]]),
      endpoints: ENDPOINTS,
    }),
    /session has expired/
  );
  await assert.rejects(
    refreshGogTokens({
      refreshToken: "refresh-1",
      fetchJson: fakeFetch([[/\/token\?/, () => json({}, 503)]]),
      endpoints: ENDPOINTS,
    }),
    /could not be reached/,
    "a GOG outage must stay recoverable instead of expiring the session"
  );
  await assert.rejects(
    refreshGogTokens({
      refreshToken: "refresh-1",
      fetchJson: fakeFetch([[/\/token\?/, () => json({}, 404)]]),
      endpoints: ENDPOINTS,
    }),
    /could not read/,
    "a missing endpoint is not proof that the user's session expired"
  );
  await assert.rejects(
    refreshGogTokens({
      refreshToken: "refresh-1",
      fetchJson: fakeFetch([[/\/token\?/, () => json("not json")]]),
      endpoints: ENDPOINTS,
    }),
    /could not read/,
    "a malformed response must stay recoverable"
  );
});

test("an expired token is reported as a session problem, and offline as offline", async () => {
  await assert.rejects(
    refreshGogTokens({
      refreshToken: "refresh-1",
      fetchJson: fakeFetch([[/\/token\?/, () => json({}, 401)]]),
      endpoints: ENDPOINTS,
    }),
    /session has expired/
  );

  await assert.rejects(
    fetchGogAccount({
      accessToken: "access-1",
      userId: "42",
      fetchJson: fakeFetch([[/\/users\/42$/, () => json({}, 503)]]),
      endpoints: ENDPOINTS,
    }),
    /could not be reached/
  );

  await assert.rejects(
    fetchGogAccount({
      accessToken: "access-1",
      userId: "42",
      fetchJson: async () => {
        throw Object.assign(new Error("dns"), { code: "ENOTFOUND" });
      },
      endpoints: ENDPOINTS,
    }),
    /could not be reached/
  );
});

test("the account name comes from the token's own user data", async () => {
  const account = await fetchGogAccount({
    accessToken: "access-1",
    userId: "42",
    fetchJson: async (url, init) => {
      assert.equal(url, "https://users.gog.com/users/42");
      assert.equal(init?.headers?.Authorization, "Bearer access-1");
      return json({ username: "fixture-player", id: "42" });
    },
    endpoints: ENDPOINTS,
  });
  assert.deepEqual(account, { username: "fixture-player", userId: "42" });
});

test("the owned library follows page tokens, dedupes and sorts", async () => {
  const pages = new Map<string, unknown>([
    [
      "",
      {
        items: [
          { product: { id: 1207658691, title: "Zeta", images: {} } },
          {
            product: {
              id: 1443370743,
              title: "Alpha",
              images: { cover: "//images.example/cover.jpg" },
            },
          },
        ],
        next_page_token: "p2",
      },
    ],
    [
      "p2",
      {
        items: [
          { product: { id: 1207658691, title: "Zeta" } },
          { product: { id: 7, title: "Beta" } },
        ],
      },
    ],
  ]);

  const games = await fetchGogOwnedGames({
    accessToken: "access-1",
    userId: "42",
    endpoints: ENDPOINTS,
    fetchJson: async (url) => {
      const token = new URL(url).searchParams.get("page_token") ?? "";
      return json(pages.get(token));
    },
  });

  assert.deepEqual(
    games.map((game) => game.title),
    ["Alpha", "Beta", "Zeta"]
  );
  assert.equal(games[0]?.coverImageUrl, "https://images.example/cover.jpg");
});

const PRODUCT = {
  id: 1443370743,
  title: "Fixture Game",
  downloads: {
    installers: [
      {
        os: "osx",
        language: "en",
        version: "9.9",
        files: [{ size: 10, downlink: "//cdn.example/mac.zip" }],
      },
      {
        os: "windows",
        language: "de",
        version: "1.0",
        files: [{ size: 10, downlink: "//cdn.example/de.exe" }],
      },
      {
        os: "windows",
        language: "en",
        version: "1.2.0.4",
        files: [
          {
            size: 4_194_304,
            downlink: "//api.example/downloads/installer.exe",
            sha256: "a".repeat(64),
          },
        ],
      },
    ],
  },
};

test("the Windows English installer is chosen with its version and hash", () => {
  const asset = selectGogInstaller({ product: PRODUCT, platform: "win32" });
  assert.equal(
    asset.downloadUrl,
    "https://api.example/downloads/installer.exe"
  );
  assert.equal(asset.fileName, "installer.exe");
  assert.equal(asset.sizeBytes, 4_194_304);
  assert.equal(asset.version, "1.2.0.4");
  assert.equal(asset.sha256, "a".repeat(64));
});

test("a system with no GOG build, or no installer at all, is refused by sentence", () => {
  assert.throws(
    () => selectGogInstaller({ product: PRODUCT, platform: "darwin" }),
    /only supported on Windows/
  );
  assert.throws(
    () =>
      selectGogInstaller({
        product: { id: 1, downloads: { installers: [] } },
        platform: "win32",
      }),
    /does not offer a downloadable build/
  );
});

test("a build without a published checksum is reported as such", () => {
  const asset = selectGogInstaller({
    product: {
      id: 1,
      downloads: {
        installers: [
          {
            os: "windows",
            language: "en",
            files: [{ size: 12, downlink: "//cdn.example/a.exe" }],
          },
        ],
      },
    },
    platform: "win32",
  });
  assert.equal(
    asset.sha256,
    null,
    "the caller refuses an unverifiable build instead of guessing"
  );
});

test("resolving an installer exchanges the downlink for the signed file URL", async () => {
  const fetchJson = fakeFetch([
    [/\/products\/1443370743\?/, () => json(PRODUCT)],
    [
      /\/downloads\/installer\.exe\?/,
      () =>
        json({ downlink: "https://cdn.example/signed/installer.exe?token=t" }),
    ],
  ]);
  const resolved = await resolveGogInstaller({
    productId: "1443370743",
    platform: "win32",
    accessToken: "access-1",
    fetchJson,
    endpoints: ENDPOINTS,
  });
  assert.equal(resolved.title, "Fixture Game");
  assert.equal(resolved.version, "1.2.0.4");
  assert.equal(
    resolved.downloadUrl,
    "https://cdn.example/signed/installer.exe?token=t"
  );
});

test("an unexpected failure never leaks a raw status or token", async () => {
  const message = describeGogError(
    new Error("request failed with access_token=secret")
  );
  assert.doesNotMatch(message, /secret/);
  assert.match(message, /GOG/);
});

test("a signed link is only accepted over https, except against a fixture base", async () => {
  const fetchJson = fakeFetch([
    [/\/products\/1443370743\?/, () => json(PRODUCT)],
    [
      /\/downloads\/installer\.exe\?/,
      () => json({ downlink: "http://127.0.0.1:9999/files/installer.exe" }),
    ],
  ]);

  await assert.rejects(
    resolveGogInstaller({
      productId: "1443370743",
      platform: "win32",
      accessToken: "access-1",
      fetchJson,
      endpoints: ENDPOINTS,
    }),
    /could not read/,
    "a normal launch refuses a plain-http download link"
  );

  process.env.GNF_GOG_FIXTURE_BASE = "http://127.0.0.1:9999";
  try {
    const resolved = await resolveGogInstaller({
      productId: "1443370743",
      platform: "win32",
      accessToken: "access-1",
      fetchJson,
      endpoints: resolveGogEndpoints(process.env),
    });
    assert.equal(
      resolved.downloadUrl,
      "http://127.0.0.1:9999/files/installer.exe"
    );
  } finally {
    delete process.env.GNF_GOG_FIXTURE_BASE;
  }
});

test("real Galaxy release records use Bearer auth and resolve GOG-owned metadata", async () => {
  const requested: string[] = [];
  const games = await fetchGogOwnedGames({
    accessToken: "access-1",
    userId: "42",
    endpoints: ENDPOINTS,
    fetchJson: async (raw, init) => {
      const url = new URL(raw);
      assert.equal(init?.headers?.Authorization, "Bearer access-1");
      assert.equal(url.searchParams.has("access_token"), false);
      requested.push(url.pathname);
      if (url.pathname === "/users/42/releases") {
        return json({
          items: [
            { platform_id: "gog", external_id: "123", owned: true },
            { platform_id: "gog", external_id: "123", owned: true },
            { platform_id: "gog", external_id: "124", owned: false },
            { platform_id: "steam", external_id: "125", owned: true },
            { platform_id: "gog", external_id: "126" },
          ],
        });
      }
      assert.equal(url.pathname, "/products/123");
      return json({
        id: 123,
        title: "Owned game",
        images: {
          logo2x: "//gog.example/cover.jpg",
          icon: "//gog.example/icon.png",
        },
      });
    },
  });
  assert.deepEqual(requested, ["/users/42/releases", "/products/123"]);
  assert.equal(games.length, 1);
  assert.equal(games[0]?.title, "Owned game");
  assert.equal(games[0]?.coverImageUrl, "https://gog.example/cover.jpg");
  assert.equal(games[0]?.iconUrl, "https://gog.example/icon.png");
});

test("an unreadable account profile or missing token identity has a stage-specific error", async () => {
  await assert.rejects(
    fetchGogAccount({
      accessToken: "secret",
      userId: "42",
      endpoints: ENDPOINTS,
      fetchJson: async () => json({ isLoggedIn: false }),
    }),
    /unreadable account profile response/
  );
  await assert.rejects(
    fetchGogAccount({
      accessToken: "secret",
      userId: null,
      endpoints: ENDPOINTS,
      fetchJson: async () => {
        assert.fail("No request without a user id");
      },
    }),
    /account identifier/
  );
});
