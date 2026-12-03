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

export const getReleaseMetadata = (version) => {
  const isLegacy = LEGACY_PATTERN.test(version);
  const isPrerelease = version.includes("-");
  const channel = isLegacy ? "mi-stable" : isPrerelease ? "beta" : "latest";

  const tag = `${isLegacy ? "mi-" : ""}v${version}`;
  const revision = isLegacy ? version.match(/-mi\.(\d+)$/)?.[1] : undefined;

  return {
    version,
    isLegacy,
    isPrerelease,
    channel,
    windowsYml: `${channel}.yml`,
    linuxYml: `${channel}-linux.yml`,
    // Plain SemVer tags let GitHubProvider discover prereleases. The bridge
    // tag carries the `mi-stable` prerelease component so an mi.19 client picks
    // it and then fetches `mi-stable.yml` from the same release.
    tag,
    bridgeTag: isLegacy
      ? `v${version.split("-")[0]}-mi-stable.${revision}`
      : tag,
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
