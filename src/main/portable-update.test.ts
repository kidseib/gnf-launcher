import assert from "node:assert/strict";
import test from "node:test";
import { getPortableUpdateNotice } from "./portable-update.js";

const release = {
  tag_name: "v1.0.7",
  draft: false,
  prerelease: false,
  html_url: "https://untrusted.example",
  assets: [{ name: "gnf-launcher-1.0.7-portable.exe" }, { name: "SHA256SUMS-windows.txt" }],
};

test("portable update notices use the official release page, not an external URL", () => {
  assert.deepEqual(getPortableUpdateNotice("1.0.6", release), {
    version: "1.0.7",
    releaseUrl: "https://github.com/kidseib/gnf-launcher/releases/tag/v1.0.7",
  });
  assert.equal(getPortableUpdateNotice("1.0.7", release), null);
  assert.equal(getPortableUpdateNotice("1.0.8", release), null);
  assert.equal(getPortableUpdateNotice("1.0.6", { ...release, draft: true }), null);
  assert.equal(getPortableUpdateNotice("1.0.6", { ...release, prerelease: true }), null);
  assert.equal(getPortableUpdateNotice("1.0.6", { ...release, assets: release.assets.slice(0, 1) }), null);
  assert.equal(getPortableUpdateNotice("1.0.6", { ...release, tag_name: "v4.4.2" }), null);
});
