import assert from "node:assert/strict";
import test from "node:test";
import {
  getPortableUpdateNotice,
  selectPortableUpdateNotice,
  selectWindowsTesterUpdate,
} from "./portable-update.js";

const release = {
  tag_name: "v1.0.7",
  draft: false,
  prerelease: false,
  html_url: "https://untrusted.example",
  assets: [
    { name: "gnf-launcher-1.0.7-portable.exe" },
    { name: "SHA256SUMS-windows.txt" },
  ],
};

test("portable update notices use the official release page, not an external URL", () => {
  assert.deepEqual(getPortableUpdateNotice("1.0.6", release), {
    version: "1.0.7",
    releaseUrl: "https://github.com/kidseib/gnf-launcher/releases/tag/v1.0.7",
  });
  assert.equal(getPortableUpdateNotice("1.0.7", release), null);
  assert.equal(getPortableUpdateNotice("1.0.8", release), null);
  assert.equal(
    getPortableUpdateNotice("1.0.6", { ...release, draft: true }),
    null
  );
  assert.equal(
    getPortableUpdateNotice("1.0.6", { ...release, prerelease: true }),
    null
  );
  assert.equal(
    getPortableUpdateNotice("1.0.6", {
      ...release,
      assets: release.assets.slice(0, 1),
    }),
    null
  );
  assert.equal(
    getPortableUpdateNotice("1.0.6", { ...release, tag_name: "v4.4.2" }),
    null
  );
});

test("test releases notify existing testers, but not stable users", () => {
  const preview = {
    ...release,
    prerelease: true,
    assets: [
      { name: "GNF-Launcher-1.0.7-Windows-Portable.exe" },
      { name: "SHA256SUMS-windows.txt" },
    ],
  };
  const current = { tag_name: "v1.0.6", draft: false, prerelease: true };
  assert.equal(selectPortableUpdateNotice("1.0.6", [preview]), null);
  assert.equal(
    selectPortableUpdateNotice("1.0.6", [preview, current])?.version,
    "1.0.7"
  );
  assert.equal(
    selectPortableUpdateNotice("1.0.6", [
      preview,
      { ...current, prerelease: false },
    ]),
    null
  );
  assert.equal(
    selectPortableUpdateNotice("1.0.6", [release, current])?.version,
    "1.0.7"
  );
});

test("installed Windows testers select an exact numeric release feed and stable users do not", () => {
  const current = { tag_name: "v1.0.6", draft: false, prerelease: true };
  const candidate = {
    ...release,
    prerelease: true,
    assets: [
      { name: "latest.yml" },
      { name: "SHA256SUMS-windows.txt" },
      { name: "gnf-launcher-1.0.7-setup.exe" },
    ],
  };
  assert.deepEqual(selectWindowsTesterUpdate("1.0.6", [current, candidate]), {
    version: "1.0.7",
    feedUrl:
      "https://github.com/kidseib/gnf-launcher/releases/download/v1.0.7/",
  });
  assert.equal(selectWindowsTesterUpdate("1.0.6", [candidate]), null);
  assert.equal(
    selectWindowsTesterUpdate("1.0.6", [
      { ...current, prerelease: false },
      candidate,
    ]),
    null
  );
  assert.equal(
    selectWindowsTesterUpdate("1.0.6", [
      current,
      { ...candidate, assets: candidate.assets.slice(0, 2) },
    ]),
    null
  );
});
