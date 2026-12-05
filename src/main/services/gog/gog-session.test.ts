import assert from "node:assert/strict";
import test from "node:test";

import {
  GogSessionStore,
  describeGogSessionState,
  isGogSessionExpired,
  type GogSession,
  type GogSessionIo,
} from "./gog-session.js";

const SESSION: GogSession = {
  accessToken: "access-1",
  refreshToken: "refresh-1",
  expiresAt: "2026-12-05T12:00:00.000Z",
  userId: "42",
  username: "fixture-player",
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
    // A reversible stand-in for safeStorage: the store must never write the
    // plaintext, so a cipher that visibly transforms it is enough here.
    encrypt: (plaintext) => `enc:${Buffer.from(plaintext).toString("base64")}`,
    decrypt: (ciphertext) => {
      if (!ciphertext.startsWith("enc:")) throw new Error("bad ciphertext");
      return Buffer.from(ciphertext.slice(4), "base64").toString("utf8");
    },
  };
  return {
    io,
    raw: () => stored,
  };
};

test("a saved session round-trips without ever writing plain tokens", async () => {
  const { io, raw } = createIo();
  const store = new GogSessionStore(io);

  await store.save(SESSION);
  assert.ok(raw());
  assert.ok(!raw()!.includes("access-1"), "the stored blob is encrypted");
  assert.ok(!raw()!.includes("refresh-1"));

  assert.deepEqual(await store.load(), SESSION);
});

test("clearing the session signs the account out", async () => {
  const { io, raw } = createIo();
  const store = new GogSessionStore(io);
  await store.save(SESSION);
  await store.clear();
  assert.equal(raw(), null);
  assert.equal(await store.load(), null);
});

test("an unreadable blob reads as signed out instead of throwing", async () => {
  const { io } = createIo();
  await io.write("not-our-ciphertext");
  const store = new GogSessionStore(io);
  assert.equal(await store.load(), null);
});

test("a partial session is refused rather than used", async () => {
  const { io } = createIo();
  await io.write(io.encrypt(JSON.stringify({ accessToken: "access-1" })));
  const store = new GogSessionStore(io);
  assert.equal(await store.load(), null);
});

test("account states never turn a failed read into a connected account", () => {
  const stored = describeGogSessionState(SESSION, { state: "connected" });
  assert.equal(stored.connected, true);
  assert.equal(stored.state, "connected");
  assert.equal(stored.username, "fixture-player");

  const offline = describeGogSessionState(null, {
    state: "error",
    username: SESSION.username,
    error: "GOG could not be reached. Check your connection and try again.",
  });
  assert.equal(offline.connected, false);
  assert.equal(offline.state, "error");
  assert.equal(offline.username, "fixture-player");
  assert.match(offline.error ?? "", /could not be reached/);

  const expired = describeGogSessionState(null, {
    state: "expired",
    username: SESSION.username,
    error: "Your GOG session has expired.",
  });
  assert.equal(expired.connected, false);
  assert.equal(expired.state, "expired");

  const signedOut = describeGogSessionState(null, { state: "signed-out" });
  assert.equal(signedOut.connected, false);
  assert.equal(signedOut.state, "signed-out");
  assert.equal(signedOut.error, null);
});

test("expiry is checked a minute early so a library read cannot fail mid-way", () => {
  const base = Date.parse("2026-12-05T12:00:00.000Z");
  assert.equal(isGogSessionExpired(SESSION, base), true);
  assert.equal(isGogSessionExpired(SESSION, base - 61_000), false);
  assert.equal(
    isGogSessionExpired({ ...SESSION, expiresAt: null }, base),
    false,
    "a token without an expiry is not assumed dead"
  );
});
