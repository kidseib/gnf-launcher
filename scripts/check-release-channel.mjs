#!/usr/bin/env node
/**
 * Keeps electron-builder's release channel in sync with the product version.
 *
 * A beta version (1.0.0-beta.1) publishes `beta.yml`, a stable version (1.0.0)
 * publishes `latest.yml`, and the legacy `4.4.2-mi.20` bridge must still publish
 * `mi-stable.yml` for existing installations. The updater chooses the channel
 * file from the running version, so a mismatch makes the release invisible.
 */
import { readFileSync } from "node:fs";
import { getReleaseMetadata } from "./release-metadata.mjs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const builder = readFileSync("electron-builder.yml", "utf8");
const publishBlock = builder.split(/^publish:/m)[1] ?? "";
const channel = /^\s+channel:\s*["']?([^"'\s#]+)["']?/m.exec(publishBlock)?.[1];
const expected = getReleaseMetadata(String(pkg.version)).channel;

if (!channel) {
  console.error("electron-builder.yml has no publish.channel");
  process.exit(1);
}

if (channel !== expected) {
  console.error(
    `Release channel mismatch: package ${pkg.version} must use "${expected}", but electron-builder.yml uses "${channel}". ` +
      `Update publish.channel before packaging this release.`
  );
  process.exit(1);
}

console.log(
  `Release channel "${channel}" matches package version ${pkg.version}.`
);
