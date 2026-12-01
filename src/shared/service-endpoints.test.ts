import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_SERVICE_ENDPOINTS,
  normalizeServiceUrl,
  resolveOptionalServiceUrl,
  resolveServiceUrl,
  validateServiceUrl,
} from "./service-endpoints.js";

test("empty and whitespace endpoints fall back to the verified default", () => {
  assert.equal(
    resolveServiceUrl("", DEFAULT_SERVICE_ENDPOINTS.api),
    DEFAULT_SERVICE_ENDPOINTS.api
  );
  assert.equal(
    resolveServiceUrl("   ", DEFAULT_SERVICE_ENDPOINTS.auth),
    DEFAULT_SERVICE_ENDPOINTS.auth
  );
  assert.equal(resolveOptionalServiceUrl(undefined), null);
});

test("configured endpoints are normalized without trailing slashes", () => {
  assert.equal(
    normalizeServiceUrl("https://example.test/api///"),
    "https://example.test/api"
  );
  assert.equal(
    resolveServiceUrl(
      "https://example.test/api/",
      DEFAULT_SERVICE_ENDPOINTS.api
    ),
    "https://example.test/api"
  );
});

test("malformed or non-http endpoints are rejected", () => {
  assert.equal(normalizeServiceUrl("not a url"), null);
  assert.equal(normalizeServiceUrl("ftp://example.test/file"), null);
  assert.equal(normalizeServiceUrl("https://"), null);
});

test("production validation accepts https and loopback http", () => {
  assert.deepEqual(
    validateServiceUrl("API", undefined, DEFAULT_SERVICE_ENDPOINTS.api),
    { ok: true, resolved: DEFAULT_SERVICE_ENDPOINTS.api }
  );

  assert.deepEqual(
    validateServiceUrl("API", "http://127.0.0.1:8787/", "https://fallback"),
    { ok: true, resolved: "http://127.0.0.1:8787" }
  );
});

test("production validation rejects public http and malformed values", () => {
  const insecure = validateServiceUrl(
    "API",
    "http://example.test/api",
    "https://fallback"
  );
  assert.equal(insecure.ok, false);
  assert.match(insecure.reason ?? "", /must use https/);

  const malformed = validateServiceUrl("API", "://bad", "https://fallback");
  assert.equal(malformed.ok, false);
  assert.match(malformed.reason ?? "", /not a valid absolute/);
});
