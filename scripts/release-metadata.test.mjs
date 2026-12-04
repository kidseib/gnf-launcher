import assert from "node:assert/strict";
import test from "node:test";
import { getReleaseMetadata } from "./release-metadata.mjs";

test("GNF beta uses the beta channel and plain SemVer tag", () => {
  assert.deepEqual(getReleaseMetadata("1.0.0-beta.1"), {
    version: "1.0.0-beta.1",
    isLegacy: false,
    isPrerelease: true,
    channel: "beta",
    windowsYml: "beta.yml",
    linuxYml: "beta-linux.yml",
    tag: "v1.0.0-beta.1",
    bridgeTag: "v1.0.0-beta.1",
  });
});

test("legacy bridge keeps the old mi-stable channel and tag", () => {
  assert.deepEqual(getReleaseMetadata("4.4.2-mi.20"), {
    version: "4.4.2-mi.20",
    isLegacy: true,
    isPrerelease: true,
    channel: "mi-stable",
    windowsYml: "mi-stable.yml",
    linuxYml: "mi-stable-linux.yml",
    tag: "v4.4.2-mi-stable.20",
    bridgeTag: "v4.4.2-mi-stable.20",
  });
});

test("bridge version is accepted by the 4.4.2-mi.19 update policy", () => {
  const metadata = getReleaseMetadata("4.4.2-mi.20");
  assert.match(metadata.version, /^\d+\.\d+\.\d+-mi\.\d+$/);
  assert.equal(metadata.tag, "v4.4.2-mi-stable.20");
});

test("legacy mi.N versions still use their own mi channel", () => {
  assert.deepEqual(getReleaseMetadata("4.4.2-mi.19"), {
    version: "4.4.2-mi.19",
    isLegacy: true,
    isPrerelease: true,
    channel: "mi",
    windowsYml: "mi.yml",
    linuxYml: "mi-linux.yml",
    tag: "v4.4.2-mi.19",
    bridgeTag: "v4.4.2-mi.19",
  });
});

test("stable GNF uses latest.yml", () => {
  assert.deepEqual(getReleaseMetadata("1.0.0"), {
    version: "1.0.0",
    isLegacy: false,
    isPrerelease: false,
    channel: "latest",
    windowsYml: "latest.yml",
    linuxYml: "latest-linux.yml",
    tag: "v1.0.0",
    bridgeTag: "v1.0.0",
  });
});
