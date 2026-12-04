#!/usr/bin/env node
/**
 * Single source of release metadata.
 *
 * electron-updater looks for a channel-named YAML file in the GitHub release,
 * and the old fork shipped `mi-stable.yml`. GNF beta ships `beta.yml`, stable
 * GNF ships `latest.yml`. The workflows consume these values instead of
 * hard-coding one channel, so the bridge and the GNF line can both be built.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const LEGACY_PATTERN = /^\d+\.\d+\.\d+-mi\.\d+$/;

/**
 * The one-time legacy bridge needs two different strings. A
 * `4.4.2-mi.19` client selects the release by the tag's first
 * prerelease (`mi-stable`) but validates the version inside
 * `mi-stable.yml` against its `-mi.<n>` policy. The tag therefore
 * carries `mi-stable` while the advertised/package version stays
 * `4.4.2-mi.20`.
 */
export const BRIDGE_VERSION = "4.4.2-mi.20";
export const BRIDGE_TAG = "v4.4.2-mi-stable.20";

export const getReleaseMetadata = (version) => {
  const isBridge = version === BRIDGE_VERSION;
  const isLegacy = LEGACY_PATTERN.test(version);
  const isPrerelease = version.includes("-");
  const channel = isBridge
    ? "mi-stable"
    : isLegacy
      ? "mi"
      : isPrerelease
        ? "beta"
        : "latest";

  const tag = isBridge ? BRIDGE_TAG : `v${version}`;
  return {
    version,
    isLegacy,
    isPrerelease,
    channel,
    windowsYml: `${channel}.yml`,
    linuxYml: `${channel}-linux.yml`,
    // A `4.4.2-mi.19` client carries the `mi-stable` channel, selects a
    // release whose first prerelease is `mi-stable`, and requests
    // `mi-stable.yml` from that release.
    tag,
    bridgeTag: isBridge ? BRIDGE_TAG : tag,
  };
};

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const metadata = getReleaseMetadata(String(pkg.version));
  const args = process.argv.slice(2);
  const tagIndex = args.indexOf("--validate-tag");

  if (tagIndex >= 0) {
    const tag = args[tagIndex + 1];
    if (tag !== metadata.tag && tag !== metadata.bridgeTag) {
      console.error(
        `Tag ${tag ?? "(missing)"} does not match package ${metadata.version}; expected ${metadata.tag} or ${metadata.bridgeTag}`
      );
      process.exit(1);
    }
  }

  if (args.includes("--github-output")) {
    const output = [
      `channel=${metadata.channel}`,
      `windows_yml=${metadata.windowsYml}`,
      `linux_yml=${metadata.linuxYml}`,
      `prerelease=${metadata.isPrerelease}`,
      `tag=${metadata.tag}`,
    ].join("\n");
    appendFileSync(process.env.GITHUB_OUTPUT ?? "/dev/stdout", `${output}\n`);
  } else {
    console.log(JSON.stringify(metadata, null, 2));
  }
}
