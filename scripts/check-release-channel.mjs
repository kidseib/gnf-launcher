#!/usr/bin/env node
/**
 * Keeps electron-builder's release channel in sync with the product version.
 *
 * A prerelease version (1.0.0-beta.1) must publish `beta.yml`; a stable version
 * (1.0.0) must publish `latest.yml`. The updater chooses the channel file from
 * the running version, so a mismatch would make the release invisible to its
 * own users. This gate makes the switch explicit instead of silent.
 */
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const builder = readFileSync("electron-builder.yml", "utf8");
const publishBlock = builder.split(/^publish:/m)[1] ?? "";
const channel = /^\s+channel:\s*["']?([^"'\s#]+)["']?/m.exec(publishBlock)?.[1];
const expected = String(pkg.version).includes("-") ? "beta" : "latest";

if (!channel) {
  console.error("electron-builder.yml has no publish.channel");
  process.exit(1);
}

if (channel !== expected) {
  console.error(
    `Release channel mismatch: package ${pkg.version} must use "${expected}", but electron-builder.yml uses "${channel}". ` +
      `Update publish.channel before packaging a stable or beta release.`
  );
  process.exit(1);
}

console.log(
  `Release channel "${channel}" matches package version ${pkg.version}.`
);
