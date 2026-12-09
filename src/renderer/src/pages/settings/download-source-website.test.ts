import assert from "node:assert/strict";
import { test } from "node:test";
import { getDownloadSourceWebsite } from "./download-source-website.js";

test("source website uses the recorded HTTP(S) host without leaking feed paths or queries", () => {
  assert.deepEqual(
    getDownloadSourceWebsite("https://example.org/feed.json?token=secret"),
    { host: "example.org", href: "https://example.org" }
  );
  assert.equal(getDownloadSourceWebsite("file:///tmp/feed.json"), null);
  assert.equal(getDownloadSourceWebsite("javascript:alert(1)"), null);
  assert.equal(
    getDownloadSourceWebsite("https://user:pass@example.org/feed.json"),
    null
  );
  assert.equal(getDownloadSourceWebsite("not a URL"), null);
});
