/**
 * Product versioning for GNF Launcher.
 *
 * GNF uses independent semantic versions (the first beta is `1.0.0-beta.1`).
 * The pre-GNF fork line used `<upstream>-mi.<n>` (for example `4.4.2-mi.19`).
 * Both lines remain understood so an existing installation can move to GNF
 * without being stranded or silently downgraded.
 *
 * The GNF line is the successor of the legacy line. Semver alone would order
 * `1.0.0-beta.1` *below* `4.4.2-mi.19` because 1 < 4, which would make every
 * existing user miss the first GNF release. `compareProductVersions` therefore
 * applies one explicit epoch rule: any GNF version is newer than any legacy
 * fork version. Within the GNF line, normal SemVer precedence applies.
 *
 * GNF owns the 0–3 major range. Hydra upstream is on 4.x, so a plain upstream
 * `4.4.2` must never parse as a GNF version; that is the last line of defence
 * if the update feed is ever misconfigured. Moving GNF past 4.0 requires a
 * deliberate revisit of this boundary and its tests.
 */

const LEGACY_FORK_PATTERN = /^(\d+)\.(\d+)\.(\d+)-mi\.(\d+)$/;
const SEMVER_PATTERN =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/** Hydra upstream base of the fork this product line was cut from. */
export const UPSTREAM_BASE_VERSION = "4.4.2";

/** Exclusive upper bound of the major range reserved for GNF. */
export const GNF_MAX_MAJOR_EXCLUSIVE = 4;

export type VersionLine = "gnf" | "legacy-fork";

export interface LegacyForkVersion {
  line: "legacy-fork";
  major: number;
  minor: number;
  patch: number;
  revision: number;
  raw: string;
}

export interface GnfVersion {
  line: "gnf";
  major: number;
  minor: number;
  patch: number;
  /** SemVer prerelease identifiers; empty for a release. */
  prerelease: readonly string[];
  raw: string;
}

export type ProductVersion = GnfVersion | LegacyForkVersion;

const isNumericIdentifier = (identifier: string): boolean =>
  /^\d+$/.test(identifier);

const isValidPrerelease = (identifiers: readonly string[]): boolean => {
  for (const identifier of identifiers) {
    if (identifier.length === 0) return false;
    if (isNumericIdentifier(identifier) && identifier.length > 1) {
      // SemVer forbids leading zeroes in numeric identifiers.
      if (identifier.startsWith("0")) return false;
    }
  }
  return true;
};

export const parseLegacyForkVersion = (
  version: string
): LegacyForkVersion | null => {
  if (typeof version !== "string") return null;
  const trimmed = version.trim();
  const match = LEGACY_FORK_PATTERN.exec(trimmed);
  if (!match) return null;

  const [, major, minor, patch, revision] = match;

  return {
    line: "legacy-fork",
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    revision: Number(revision),
    raw: trimmed,
  };
};

export const isLegacyForkVersion = (version: string): boolean =>
  parseLegacyForkVersion(version) !== null;

export const parseGnfVersion = (version: string): GnfVersion | null => {
  if (typeof version !== "string") return null;
  const trimmed = version.trim();
  const match = SEMVER_PATTERN.exec(trimmed);
  if (!match) return null;

  const [, major, minor, patch, prerelease] = match;
  const majorNumber = Number(major);

  // A bare upstream release (`4.4.2`, `5.0.0`) is valid SemVer but is not ours.
  if (majorNumber >= GNF_MAX_MAJOR_EXCLUSIVE) return null;

  const identifiers = prerelease ? prerelease.split(".") : [];
  if (!isValidPrerelease(identifiers)) return null;

  return {
    line: "gnf",
    major: majorNumber,
    minor: Number(minor),
    patch: Number(patch),
    prerelease: identifiers,
    raw: trimmed,
  };
};

export const isGnfVersion = (version: string): boolean =>
  parseGnfVersion(version) !== null;

export const isProductVersion = (version: string): boolean =>
  isGnfVersion(version) || isLegacyForkVersion(version);

export const isGnfPrerelease = (version: string): boolean => {
  const parsed = parseGnfVersion(version);
  return parsed !== null && parsed.prerelease.length > 0;
};

const comparePrerelease = (
  left: readonly string[],
  right: readonly string[]
): number => {
  // A release sorts after every prerelease of the same core version.
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;

  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;

    const aNumeric = isNumericIdentifier(a);
    const bNumeric = isNumericIdentifier(b);
    if (aNumeric && bNumeric) {
      const difference = Number(a) - Number(b);
      if (difference !== 0) return difference < 0 ? -1 : 1;
      continue;
    }
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a < b ? -1 : 1;
  }
  return 0;
};

export const compareGnfVersions = (
  left: GnfVersion,
  right: GnfVersion
): number =>
  left.major - right.major ||
  left.minor - right.minor ||
  left.patch - right.patch ||
  comparePrerelease(left.prerelease, right.prerelease);

/**
 * Orders two product versions across both lines.
 *
 * Returns null when either value is not a product version; callers must treat
 * that as "do not install" rather than guessing.
 */
export const compareProductVersions = (
  left: string,
  right: string
): number | null => {
  const a = parseGnfVersion(left) ?? parseLegacyForkVersion(left);
  const b = parseGnfVersion(right) ?? parseLegacyForkVersion(right);
  if (!a || !b) return null;
  if (a.line === b.line) {
    return a.line === "gnf"
      ? compareGnfVersions(a, b as GnfVersion)
      : a.major - b.major ||
          a.minor - b.minor ||
          a.patch - b.patch ||
          (a as LegacyForkVersion).revision -
            (b as LegacyForkVersion).revision;
  }
  return a.line === "gnf" ? 1 : -1;
};
