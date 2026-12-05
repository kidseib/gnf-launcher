/**
 * RecompLauncher publishes beta releases on GitHub, so every release is marked
 * prerelease and `/releases/latest` does not resolve. This module picks the
 * newest published build and the one asset that can be installed on the current
 * system, without touching the network so it stays testable offline.
 */

export const RECOMPLAUNCHER_RELEASES_URL =
  "https://api.github.com/repos/elripalda/RecompLauncher/releases?per_page=15";

export const RECOMPLAUNCHER_PROJECT_URL =
  "https://github.com/elripalda/RecompLauncher/releases";

/** How an asset is turned into a runnable launcher. */
export type RecompLauncherArchive = "nsis" | "appimage";

export interface RecompLauncherAsset {
  name: string;
  url: string;
  size: number;
  /** Lowercase hex, or null when the release published no digest. */
  sha256: string | null;
}

export interface RecompLauncherRelease {
  tag: string;
  version: string;
  name: string;
  publishedAt: string;
  url: string;
  asset: RecompLauncherAsset;
  archive: RecompLauncherArchive;
}

interface GithubAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  digest?: unknown;
}

interface GithubRelease {
  tag_name?: unknown;
  name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  html_url?: unknown;
  assets?: unknown;
}

const asString = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** `v0.95.0-beta.1` → `0.95.0-beta.1`. */
export const parseRecompLauncherVersion = (tag: string) =>
  tag.trim().replace(/^v/i, "");

const parseIdentifier = (value: string) => {
  if (/^\d+$/.test(value)) return Number(value);
  return value;
};

/**
 * Semver ordering, prerelease included: RecompLauncher only ships betas, and
 * `0.95.0-beta.70` → `0.95.0-beta.71` has to count as an update.
 */
export const compareRecompLauncherVersions = (
  left: string,
  right: string
): number => {
  const [leftCore = "", leftPre] = left.trim().split("-", 2) as [
    string,
    string | undefined,
  ];
  const [rightCore = "", rightPre] = right.trim().split("-", 2) as [
    string,
    string | undefined,
  ];

  const leftParts = leftCore.split(".").map((part) => Number(part) || 0);
  const rightParts = rightCore.split(".").map((part) => Number(part) || 0);
  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }

  // A release outranks its own prereleases.
  if (!leftPre && !rightPre) return 0;
  if (!leftPre) return 1;
  if (!rightPre) return -1;

  const leftIds = leftPre.split(".");
  const rightIds = rightPre.split(".");
  const length = Math.max(leftIds.length, rightIds.length);
  for (let index = 0; index < length; index += 1) {
    const a = leftIds[index];
    const b = rightIds[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const parsedA = parseIdentifier(a);
    const parsedB = parseIdentifier(b);
    if (typeof parsedA === "number" && typeof parsedB === "number") {
      if (parsedA !== parsedB) return Math.sign(parsedA - parsedB);
      continue;
    }
    if (typeof parsedA === "number") return -1;
    if (typeof parsedB === "number") return 1;
    if (parsedA !== parsedB) return parsedA < parsedB ? -1 : 1;
  }
  return 0;
};

/**
 * The Windows build only ships an NSIS installer and Linux only ships AppImage
 * and deb packages. GNF unpacks the installer's payload instead of running it,
 * so the install stays portable and can be rolled back atomically.
 */
export const selectRecompLauncherAsset = (
  assets: { name: string; url: string; size: number; digest: unknown }[],
  platform: NodeJS.Platform,
  arch: string
): { asset: RecompLauncherAsset; archive: RecompLauncherArchive } | null => {
  const candidates = assets.map((asset) => ({
    ...asset,
    lower: asset.name.toLowerCase(),
  }));

  const pick = (
    test: (name: string) => boolean,
    archive: RecompLauncherArchive
  ) => {
    const found = candidates.find((asset) => test(asset.lower));
    if (!found) return null;
    return {
      archive,
      asset: {
        name: found.name,
        url: found.url,
        size: found.size,
        sha256:
          typeof found.digest === "string" &&
          found.digest.toLowerCase().startsWith("sha256:")
            ? found.digest.slice("sha256:".length).toLowerCase()
            : null,
      },
    };
  };

  if (platform === "win32") {
    return pick((name) => name.endsWith("_x64-setup.exe"), "nsis");
  }
  if (platform === "linux") {
    // The AppImage is x86_64 only; there is no aarch64 build to install yet.
    if (arch !== "x64") return null;
    return pick((name) => name.endsWith("_amd64.appimage"), "appimage");
  }
  return null;
};

const parseRelease = (
  raw: unknown,
  platform: NodeJS.Platform,
  arch: string
): RecompLauncherRelease | null => {
  if (!raw || typeof raw !== "object") return null;
  const release = raw as GithubRelease;
  if (release.draft === true) return null;

  const tag = asString(release.tag_name);
  const url = asString(release.html_url);
  const publishedAt = asString(release.published_at);
  if (!tag || !url || !publishedAt) return null;
  if (!Array.isArray(release.assets)) return null;

  const assets = (release.assets as GithubAsset[]).flatMap((entry) => {
    const name = asString(entry.name);
    const downloadUrl = asString(entry.browser_download_url);
    if (!name || !downloadUrl) return [];
    const size = typeof entry.size === "number" ? entry.size : 0;
    return [{ name, url: downloadUrl, size, digest: entry.digest }];
  });

  const selected = selectRecompLauncherAsset(assets, platform, arch);
  if (!selected) return null;

  return {
    tag,
    version: parseRecompLauncherVersion(tag),
    name: asString(release.name) ?? tag,
    publishedAt,
    url,
    asset: selected.asset,
    archive: selected.archive,
  };
};

/** Every release that has an installable asset for this system, newest first. */
export const parseRecompLauncherReleases = (
  raw: unknown,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): RecompLauncherRelease[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => parseRelease(entry, platform, arch))
    .filter((entry): entry is RecompLauncherRelease => entry !== null)
    .sort((left, right) => {
      const byVersion = compareRecompLauncherVersions(
        right.version,
        left.version
      );
      if (byVersion !== 0) return byVersion;
      return right.publishedAt.localeCompare(left.publishedAt);
    });
};

export const pickLatestRecompLauncherRelease = (
  releases: RecompLauncherRelease[]
): RecompLauncherRelease | null => releases[0] ?? null;

/** Why this system cannot be served, in a sentence a person can act on. */
export const describeUnsupportedRecompLauncherSystem = (
  platform: NodeJS.Platform,
  arch: string
): string => {
  if (platform === "darwin") {
    return "RecompLauncher only publishes a macOS disk image, which GNF cannot install automatically yet. Install it from recomplauncher.com, then point GNF at its data folder in Settings → Extensions.";
  }
  if (platform === "linux" && arch !== "x64") {
    return `RecompLauncher publishes Linux builds for x86_64 only, and this machine is ${arch}. Install it from recomplauncher.com, then point GNF at its data folder in Settings → Extensions.`;
  }
  return `GNF cannot install RecompLauncher automatically on ${platform} (${arch}). Install it from recomplauncher.com, then point GNF at its data folder in Settings → Extensions.`;
};
