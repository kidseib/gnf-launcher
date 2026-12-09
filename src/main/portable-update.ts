import {
  compareProductVersions,
  isGnfVersion,
} from "../shared/version-scheme.js";

export interface PortableUpdateNotice {
  version: string;
  releaseUrl: string;
}

/** Only a published numeric GNF release with a portable and checksum qualifies. */
export function getPortableUpdateNotice(
  currentVersion: string,
  release: unknown,
  allowTestReleases = false
): PortableUpdateNotice | null {
  if (!release || typeof release !== "object") return null;
  const { tag_name, draft, prerelease, assets } = release as {
    tag_name?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    assets?: unknown;
  };
  if (
    draft !== false ||
    (prerelease !== false && !(allowTestReleases && prerelease === true)) ||
    typeof tag_name !== "string" ||
    !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag_name) ||
    !Array.isArray(assets)
  )
    return null;
  const version = tag_name.slice(1);
  if (
    !isGnfVersion(version) ||
    compareProductVersions(version, currentVersion) !== 1
  )
    return null;
  const names = assets.flatMap((asset: unknown) =>
    asset &&
    typeof asset === "object" &&
    "name" in asset &&
    typeof asset.name === "string"
      ? [asset.name]
      : []
  );
  if (
    !names.some((name) =>
      [
        `gnf-launcher-${version}-portable.exe`,
        `GNF-Launcher-${version}-Windows-Portable.exe`,
      ].includes(name)
    ) ||
    !names.includes("SHA256SUMS-windows.txt")
  )
    return null;
  return {
    version,
    releaseUrl: `https://github.com/kidseib/gnf-launcher/releases/tag/${tag_name}`,
  };
}

/** Existing numeric test releases opt their testers into future test notices,
 * but a normal published build does not get experimental releases. */
export function selectPortableUpdateNotice(
  currentVersion: string,
  releases: unknown
): PortableUpdateNotice | null {
  if (!Array.isArray(releases)) return null;
  const allowTestReleases = releases.some(
    (release) =>
      release &&
      release.tag_name === `v${currentVersion}` &&
      release.draft === false &&
      release.prerelease === true
  );
  return releases.reduce<PortableUpdateNotice | null>((best, release) => {
    const notice = getPortableUpdateNotice(
      currentVersion,
      release,
      allowTestReleases
    );
    if (!notice) return best;
    return !best || compareProductVersions(notice.version, best.version) === 1
      ? notice
      : best;
  }, null);
}

/** Installed testers on a published numeric prerelease can safely read its
 * successor's exact latest.yml, including a newer GitHub-marked prerelease.
 * Stable installs never opt into this feed. */
export function selectWindowsTesterUpdate(
  currentVersion: string,
  releases: unknown
): { version: string; feedUrl: string } | null {
  if (
    !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(currentVersion) ||
    !Array.isArray(releases) ||
    !releases.some(
      (release) =>
        release &&
        release.tag_name === `v${currentVersion}` &&
        release.draft === false &&
        release.prerelease === true
    )
  )
    return null;

  let best: { version: string; feedUrl: string } | null = null;
  for (const release of releases) {
    if (
      !release ||
      typeof release !== "object" ||
      release.draft !== false ||
      typeof release.prerelease !== "boolean" ||
      typeof release.tag_name !== "string" ||
      !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(release.tag_name) ||
      !Array.isArray(release.assets)
    )
      continue;

    const version = release.tag_name.slice(1);
    if (
      !isGnfVersion(version) ||
      compareProductVersions(version, currentVersion) !== 1
    )
      continue;
    const names = release.assets.flatMap((asset: unknown) =>
      asset &&
      typeof asset === "object" &&
      "name" in asset &&
      typeof asset.name === "string"
        ? [asset.name]
        : []
    );
    if (
      !names.includes("latest.yml") ||
      !names.includes("SHA256SUMS-windows.txt") ||
      !names.includes(`gnf-launcher-${version}-setup.exe`)
    )
      continue;
    if (!best || compareProductVersions(version, best.version) === 1) {
      best = {
        version,
        feedUrl: `https://github.com/kidseib/gnf-launcher/releases/download/v${version}/`,
      };
    }
  }
  return best;
}
