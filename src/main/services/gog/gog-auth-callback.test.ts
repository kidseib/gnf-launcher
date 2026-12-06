import assert from "node:assert/strict";
import test from "node:test";

import {
  GOG_CLIENT_REDIRECT,
  buildGogCallbackUrl,
  buildGogAuthUrlWithRedirect,
  parseGogCallbackCode,
  resolveGogCallbackAction,
  resolveGogRedirectUri,
} from "./gog-auth-callback.js";
import { GOG_CLIENT_ID, GOG_REDIRECT_URI } from "./gog-api.js";

const CALLBACK = buildGogCallbackUrl(51234);

test("the registered redirect keeps GOG's origin=client suffix", () => {
  // GOG compares redirect_uri byte for byte; the bare path was answered with
  // redirect_uri_mismatch in a grey window after a successful sign-in.
  assert.equal(GOG_CLIENT_REDIRECT, GOG_REDIRECT_URI);
  const url = new URL(
    buildGogAuthUrlWithRedirect(
      { auth: "https://auth.gog.com" },
      GOG_CLIENT_REDIRECT
    )
  );
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://embed.gog.com/on_login_success?origin=client"
  );
});

test("GOG's relayed redirect_uri_mismatch is reported, not silently dropped", () => {
  const action = resolveGogCallbackAction(
    "https://embed.gog.com/on_login_success?origin=client&error=redirect_uri_mismatch&error_description=The%20redirect%20URI%20provided%20does%20not%20match%20registered%20URI(s)."
  );
  assert.equal(action?.kind, "error");
  assert.match(
    action?.kind === "error" ? action.message : "",
    /redirect_uri_mismatch/
  );
});

test("a cancelled sign-in keeps its own message", () => {
  assert.deepEqual(
    resolveGogCallbackAction(
      "https://embed.gog.com/on_login_success?origin=client&error=access_denied"
    ),
    { kind: "error", message: "GOG sign-in was cancelled." }
  );
});

test("a normal launch keeps GOG's registered redirect", () => {
  assert.equal(
    resolveGogRedirectUri({
      auth: "https://auth.gog.com",
      callbackUrl: CALLBACK,
    }),
    GOG_CLIENT_REDIRECT
  );
});

test("a fixture run returns to the loopback callback", () => {
  assert.equal(
    resolveGogRedirectUri({
      auth: "http://127.0.0.1:8123",
      callbackUrl: CALLBACK,
    }),
    CALLBACK
  );
});

test("the sign-in URL carries the redirect it will return to", () => {
  const url = new URL(
    buildGogAuthUrlWithRedirect(
      { auth: "https://auth.gog.com" },
      GOG_CLIENT_REDIRECT
    )
  );
  assert.equal(url.origin, "https://auth.gog.com");
  assert.equal(url.searchParams.get("client_id"), GOG_CLIENT_ID);
  assert.equal(url.searchParams.get("redirect_uri"), GOG_CLIENT_REDIRECT);
  assert.equal(url.searchParams.get("response_type"), "code");
});

test("GOG's success page hands over its code", () => {
  const action = resolveGogCallbackAction(
    `https://embed.gog.com/on_login_success?origin=client&code=abc123`
  );
  assert.deepEqual(action, { kind: "exchange", code: "abc123" });
});

test("the code is read from the callback and GOG's page only", () => {
  assert.equal(
    parseGogCallbackCode(`https://embed.gog.com/on_login_success?code=x1`),
    "x1"
  );
  assert.equal(
    parseGogCallbackCode(`${CALLBACK}?origin=client&code=x2`, CALLBACK),
    "x2"
  );
  // A GOG page that is not the return page, an external site and GNF's own
  // page must not be able to inject a code.
  assert.equal(
    parseGogCallbackCode("https://www.gog.com/games?code=injected"),
    null
  );
  assert.equal(parseGogCallbackCode("https://example.com/?code=x"), null);
  assert.equal(parseGogCallbackCode(`${CALLBACK}?code=x`, null), null);
  assert.equal(
    parseGogCallbackCode(`http://127.0.0.1:59999/gog/return?code=x`, CALLBACK),
    null
  );
});

test("an oversized code is refused before it reaches the token endpoint", () => {
  const longCode = "a".repeat(5_000);
  assert.equal(
    parseGogCallbackCode(
      `https://embed.gog.com/on_login_success?code=${longCode}`
    ),
    null
  );
});

test("a code-less success page reports a retry instead of a blank window", () => {
  const action = resolveGogCallbackAction(
    "https://embed.gog.com/on_login_success?origin=client"
  );
  assert.equal(action?.kind, "error");
  assert.match(
    action?.kind === "error" ? action.message : "",
    /did not send an authorization code/
  );
});

test("GOG's own cancellation is named as such", () => {
  const action = resolveGogCallbackAction(
    "https://embed.gog.com/on_login_success?origin=client&error=access_denied"
  );
  assert.deepEqual(action, {
    kind: "error",
    message: "GOG sign-in was cancelled.",
  });
});

test("any unrelated page is ignored", () => {
  assert.equal(resolveGogCallbackAction("https://auth.gog.com/auth"), null);
  assert.equal(
    resolveGogCallbackAction("https://steamcommunity.com/", CALLBACK),
    null
  );
  assert.equal(resolveGogCallbackAction("not a url", CALLBACK), null);
});
