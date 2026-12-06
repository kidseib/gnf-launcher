import assert from "node:assert/strict";
import test from "node:test";

import {
  GOG_CLIENT_REDIRECT,
  buildGogWindowMessagePage,
  buildGogCallbackUrl,
  buildGogAuthUrlWithRedirect,
  createGogAuthState,
  parseGogCallbackCode,
  parseGogCallbackState,
  redactGogSecrets,
  resolveGogCallbackAction,
  resolveGogRedirectUri,
  withGogAuthState,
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

test("the auth URL carries a per-attempt state GOG sends back", () => {
  const state = createGogAuthState();
  assert.match(state, /^[A-Za-z0-9_-]{24,}$/);
  assert.notEqual(createGogAuthState(), state);

  const url = new URL(
    buildGogAuthUrlWithRedirect(
      { auth: "https://auth.gog.com" },
      GOG_CLIENT_REDIRECT,
      state
    )
  );
  assert.equal(url.searchParams.get("state"), state);

  const returned = `https://embed.gog.com/on_login_success?origin=client&state=${state}&code=abc123`;
  assert.equal(parseGogCallbackState(returned), state);
  assert.deepEqual(resolveGogCallbackAction(returned, null, state), {
    kind: "exchange",
    code: "abc123",
  });
});

test("a state from another attempt is refused instead of linking it", () => {
  const action = resolveGogCallbackAction(
    "https://embed.gog.com/on_login_success?origin=client&state=stale&code=abc123",
    null,
    "expected"
  );
  assert.equal(action?.kind, "error");
  assert.match(
    action?.kind === "error" ? action.message : "",
    /different attempt/
  );
  assert.equal(
    action?.kind === "error" ? action.retryInWindow : undefined,
    true
  );
});

test("GOG omitting the state still completes, as its Galaxy client does", () => {
  // GOG has shipped the return page without state; requiring one would break
  // the only live flow we can use, so a missing value is accepted while a
  // mismatched one is not.
  assert.deepEqual(
    resolveGogCallbackAction(
      "https://embed.gog.com/on_login_success?origin=client&code=abc123",
      null,
      "expected"
    ),
    { kind: "exchange", code: "abc123" }
  );
});

test("withGogAuthState adds the state without dropping the redirect", () => {
  const url = new URL(
    withGogAuthState(
      buildGogAuthUrlWithRedirect(
        { auth: "https://auth.gog.com" },
        GOG_CLIENT_REDIRECT
      ),
      "state-1"
    )
  );
  assert.equal(url.searchParams.get("state"), "state-1");
  assert.equal(url.searchParams.get("redirect_uri"), GOG_CLIENT_REDIRECT);
});

test("a code can arrive in the fragment as well as the query", () => {
  assert.equal(
    parseGogCallbackCode(
      "https://embed.gog.com/on_login_success?origin=client#code=frag123"
    ),
    "frag123"
  );
  assert.equal(
    parseGogCallbackCode(
      "https://embed.gog.com/on_login_success?origin=client&code=query123#code=frag123"
    ),
    "query123",
    "the query value is GOG's documented one"
  );
});

test("codes and tokens never survive redaction", () => {
  const redactedUrl = redactGogSecrets(
    "https://embed.gog.com/on_login_success?origin=client&code=SECRET-CODE&state=SECRET-STATE"
  );
  assert.ok(!redactedUrl.includes("SECRET-CODE"));
  assert.ok(!redactedUrl.includes("SECRET-STATE"));
  assert.match(redactedUrl, /origin=client/);

  const redactedToken = redactGogSecrets(
    "token?access_token=SECRET-ACCESS&refresh_token=SECRET-REFRESH"
  );
  assert.ok(!redactedToken.includes("SECRET-ACCESS"));
  assert.ok(!redactedToken.includes("SECRET-REFRESH"));
  assert.ok(
    !redactGogSecrets("Authorization: Bearer SECRET-TOKEN").includes(
      "SECRET-TOKEN"
    )
  );
  assert.equal(
    redactGogSecrets("GOG could not be reached."),
    "GOG could not be reached."
  );
});

test("the terminal page tells the user what happened and cannot be blank", () => {
  const html = buildGogWindowMessagePage(
    "GOG sent no code. <script>alert(1)</script>"
  );
  assert.match(html, /GOG sign-in did not finish/);
  assert.match(html, /GOG sent no code\./);
  assert.match(html, /window\.close\(\)/);
  assert.ok(!html.includes("<script>alert(1)</script>"), "message is escaped");
});

test("a code-less success asks the window to stay with a retry message", () => {
  const action = resolveGogCallbackAction(
    "https://embed.gog.com/on_login_success?origin=client"
  );
  assert.equal(action?.kind, "error");
  assert.equal(
    action?.kind === "error" ? action.retryInWindow : undefined,
    true
  );
});

test("a custom protocol cannot inject a GOG code", () => {
  // GOG only redirects to its registered https return page. A deep link must
  // not become an account-linking oracle for another app or a website.
  assert.equal(
    resolveGogCallbackAction(
      "hydralauncher://gog/callback?code=abc123",
      CALLBACK,
      "expected"
    ),
    null
  );
  assert.equal(
    parseGogCallbackCode("hydralauncher://gog/callback?code=abc123"),
    null
  );
});
