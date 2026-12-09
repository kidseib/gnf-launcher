import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import {
  fetchGogAccount,
  fetchGogOwnedGames,
  exchangeGogCode,
  resolveGogEndpoints,
  type GogFetchJson,
} from "./gog-api.js";
import {
  createGogAuthState,
  redactGogSecrets,
  resolveGogCallbackAction,
} from "./gog-auth-callback.js";
import {
  GogSessionStore,
  describeGogSessionState,
  type GogSession,
  type GogSessionIo,
} from "./gog-session.js";

/**
 * A deterministic stand-in for the four GOG origins the sign-in touches. It
 * speaks the same wire shapes as the live API, so the whole chain — captured
 * redirect, state check, token exchange, account read, owned library, saved
 * session and restart — runs for real over HTTP without a GOG account.
 */
const startFixture = async () => {
  const requests: string[] = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    requests.push(request.url ?? "/");
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };

    if (url.pathname === "/token") {
      if (url.searchParams.get("code") === "expired-code") {
        send(400, {
          error: "invalid_grant",
          error_description: "code already used",
        });
        return;
      }
      send(200, {
        access_token: "fixture-access-token",
        refresh_token: "fixture-refresh-token",
        expires_in: 3_600,
        user_id: "42",
      });
      return;
    }

    if (url.pathname === "/users/42") {
      if (request.headers.authorization !== "Bearer fixture-access-token") {
        send(401, {});
        return;
      }
      send(200, { username: "fixture-player", id: "42" });
      return;
    }

    if (url.pathname === "/users/42/releases") {
      if (request.headers.authorization !== "Bearer fixture-access-token") {
        send(401, {});
        return;
      }
      send(200, {
        items: [
          { platform_id: "gog", external_id: "1443370743", owned: true },
          { platform_id: "gog", external_id: "1207664663", owned: true },
          { platform_id: "steam", external_id: "999", owned: true },
        ],
      });
      return;
    }

    if (request.headers.authorization === "Bearer fixture-access-token") {
      if (url.pathname === "/products/1443370743") {
        send(200, {
          id: "1443370743",
          title: "Fixture Game",
          images: {
            cover: "https://img.example/cover.jpg",
            icon: "https://img.example/icon.png",
          },
        });
        return;
      }
      if (url.pathname === "/products/1207664663") {
        send(200, {
          id: 1207664663,
          title: "Another Fixture",
          images: { logo: "//img.example/logo.jpg" },
        });
        return;
      }
    }

    send(404, { error: "not_found" });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  return {
    base,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
};

const httpFetch: GogFetchJson = async (url, init) => {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    headers: init?.headers,
  });
  return { status: response.status, body: await response.text() };
};

const createIo = () => {
  let stored: string | null = null;
  const io: GogSessionIo = {
    read: async () => stored,
    write: async (ciphertext) => {
      stored = ciphertext;
    },
    clear: async () => {
      stored = null;
    },
    encrypt: (plaintext) => `enc:${Buffer.from(plaintext).toString("base64")}`,
    decrypt: (ciphertext) => {
      if (!ciphertext.startsWith("enc:")) throw new Error("bad ciphertext");
      return Buffer.from(ciphertext.slice(4), "base64").toString("utf8");
    },
  };
  return { io, raw: () => stored };
};

test("the captured GOG return, exchange and library read survive a restart", async () => {
  const fixture = await startFixture();
  try {
    const endpoints = resolveGogEndpoints({
      GNF_GOG_FIXTURE_BASE: fixture.base,
    });
    const state = createGogAuthState();
    // This is GOG's real production return page, not the fixture loopback:
    // the packaged app sees exactly this URL before the page can render.
    const returnUrl = `https://embed.gog.com/on_login_success?origin=client&state=${state}&code=fixture-code`;

    const action = resolveGogCallbackAction(returnUrl, null, state);
    assert.deepEqual(action, { kind: "exchange", code: "fixture-code" });

    const tokens = await exchangeGogCode({
      code: action.kind === "exchange" ? action.code : "",
      fetchJson: httpFetch,
      endpoints,
    });
    assert.equal(tokens.accessToken, "fixture-access-token");
    assert.equal(tokens.refreshToken, "fixture-refresh-token");
    assert.equal(tokens.userId, "42");

    const account = await fetchGogAccount({
      accessToken: tokens.accessToken,
      userId: tokens.userId,
      fetchJson: httpFetch,
      endpoints,
    });
    assert.equal(account.username, "fixture-player");

    const library = await fetchGogOwnedGames({
      accessToken: tokens.accessToken,
      userId: "42",
      fetchJson: httpFetch,
      endpoints,
    });
    assert.deepEqual(
      library.map((game) => game.title),
      ["Another Fixture", "Fixture Game"],
      "the owned catalogue comes back sorted and complete"
    );
    const fixtureGame = library.find((game) => game.title === "Fixture Game");
    assert.equal(fixtureGame?.coverImageUrl, "https://img.example/cover.jpg");
    assert.equal(fixtureGame?.iconUrl, "https://img.example/icon.png");
    assert.equal(fixtureGame?.objectId, "1443370743");

    const { io, raw } = createIo();
    const session: GogSession = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      userId: tokens.userId ?? account.userId,
      username: account.username,
    };
    await new GogSessionStore(io).save(session);

    // No plaintext token is ever at rest, and a brand-new store (the restart)
    // reads the same connected account from disk.
    assert.ok(raw());
    assert.ok(!raw()!.includes("fixture-access-token"));
    assert.ok(!raw()!.includes("fixture-refresh-token"));
    const restarted = await new GogSessionStore(io).load();
    assert.deepEqual(restarted, session);
    const status = describeGogSessionState(restarted, { state: "connected" });
    assert.equal(status.connected, true);
    assert.equal(status.username, "fixture-player");

    // Every request line the client produced is redactable; none of these
    // logs may carry the code, access token or refresh token.
    assert.ok(fixture.requests.some((line) => line.startsWith("/token?")));
    for (const line of fixture.requests) {
      const redacted = redactGogSecrets(line);
      assert.ok(!redacted.includes("fixture-access-token"));
      assert.ok(!redacted.includes("fixture-refresh-token"));
      assert.ok(!redacted.includes("fixture-code"));
    }
  } finally {
    await fixture.close();
  }
});

test("an already-used code is retried with GOG's own reason, not an outage", async () => {
  const fixture = await startFixture();
  try {
    const endpoints = resolveGogEndpoints({
      GNF_GOG_FIXTURE_BASE: fixture.base,
    });
    await assert.rejects(
      exchangeGogCode({
        code: "expired-code",
        fetchJson: httpFetch,
        endpoints,
      }),
      (error: Error & { code?: string }) => {
        assert.equal(error.code, "gog/bad-code");
        assert.match(error.message, /Start the sign-in again/);
        assert.doesNotMatch(error.message, /invalid_grant|already used/);
        return true;
      }
    );
  } finally {
    await fixture.close();
  }
});

test("cancelling in GOG's own flow is not treated as a link", () => {
  const action = resolveGogCallbackAction(
    "https://embed.gog.com/on_login_success?origin=client&error=access_denied"
  );
  assert.deepEqual(action, {
    kind: "error",
    message: "GOG sign-in was cancelled.",
  });
});
