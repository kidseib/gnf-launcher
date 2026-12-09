import assert from "node:assert/strict";
import { test } from "node:test";

import { getDownloadSourceWebsite } from "./download-source-website.js";
import { getSourceWebsite } from "../../../../shared/source-websites.js";

test("source names open their own official site", () => {
  assert.deepEqual(getDownloadSourceWebsite("FitGirl"), {
    host: "fitgirl.site",
    href: "https://fitgirl.site",
  });
  assert.equal(getSourceWebsite("Steam"), "https://store.steampowered.com");
  assert.equal(getSourceWebsite("GOG"), "https://gog.com");
  assert.equal(
    getSourceWebsite("RecompLauncher"),
    "https://recomplauncher.com"
  );
});

test("an unknown source stays plain text, never the feed host", () => {
  assert.equal(getDownloadSourceWebsite("Some Private Tracker"), null);
  assert.equal(getDownloadSourceWebsite(""), null);
  assert.equal(getSourceWebsite("https://hydralauncher.gg/plugin/x"), null);
});
