/**
 * Package compatibility bounds.
 *
 * A bound is a plain semver-ish version (`1.0.0`, `1.0.1`, `2.0.0-beta.1`).
 * The published packages ask for `minHydraVersion: 1.0.0-beta.7`, meaning
 * "beta.7 or anything newer". The launcher's own comparison ignores
 * prerelease suffixes, so a numeric 1.0.1 already lands on the same core as
 * 1.0.0-beta.7 and always passed. This module keeps that behaviour in one
 * place and makes the upper bound just as explicit, so a package that says
 * `maxHydraVersion: 1.0.x` is still offered to 1.0.1 and refused by 2.0.0.
 *
 * Bounds are compared on `major.minor.patch` only; the prerelease suffix of a
 * bound never narrows it.
 */

const CORE_PATTERN = /^(\d+)\.(\d+)\.(\d+)/;

export const parseBoundCore = (version: string): number[] | null => {
  const match = CORE_PATTERN.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const compareCore = (left: number[], right: number[]): number => {
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }
  return 0;
};

/**
 * Orders two versions by core only. Falls back to a lexical comparison when
 * either value is not a version, so an unparsable bound never silently
 * accepts a package.
 */
export const compareGatedVersions = (left: string, right: string): number => {
  const a = parseBoundCore(left);
  const b = parseBoundCore(right);
  if (!a || !b) return left === right ? 0 : left < right ? -1 : 1;
  return compareCore(a, b);
};

export const satisfiesMinBound = (version: string, bound: string) =>
  compareGatedVersions(version, bound) >= 0;

export const satisfiesMaxBound = (version: string, bound: string) =>
  compareGatedVersions(version, bound) <= 0;

/** True when the version is inside both bounds (either may be absent). */
export const isWithinBounds = (
  version: string,
  bounds: { min?: string; max?: string }
) => {
  // A bound that cannot be read is refused rather than ignored: an index that
  // ships one is broken, and installing past it is the worse outcome.
  if (bounds.min && !parseBoundCore(bounds.min)) return false;
  if (bounds.max && !parseBoundCore(bounds.max)) return false;
  if (bounds.min && !satisfiesMinBound(version, bounds.min)) return false;
  if (bounds.max && !satisfiesMaxBound(version, bounds.max)) return false;
  return true;
};
