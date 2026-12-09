import { compareProductVersions, isGnfVersion } from "../shared/version-scheme.js";

export interface PortableUpdateNotice {
  version: string;
  releaseUrl: string;
}

/** Only a published numeric GNF release with a portable and checksum qualifies. */
export function getPortableUpdateNotice(
  currentVersion: string,
  release: unknown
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
    prerelease !== false ||
    typeof tag_name !== "string" ||
    !/^v[0-9]+\.[0-9]+\.[0-9]+$/.test(tag_name) ||
    !Array.isArray(assets)
  ) return null;
  const version = tag_name.slice(1);
  if (!isGnfVersion(version) || compareProductVersions(version, currentVersion) !== 1) return null;
  const names = assets.flatMap((asset: unknown) =>
    asset && typeof asset === "object" && "name" in asset && typeof asset.name === "string"
      ? [asset.name] : []
  );
  if (!names.includes(`gnf-launcher-${version}-portable.exe`) || !names.includes("SHA256SUMS-windows.txt")) return null;
  return {
    version,
    releaseUrl: `https://github.com/kidseib/gnf-launcher/releases/tag/${tag_name}`,
  };
}
