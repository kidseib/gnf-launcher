/**
 * Update policy for Hydra More Integrations.
 *
 * Pure functions only: no Electron, no filesystem, no network. This is the
 * single place that decides whether an update may be offered or installed, so
 * it can be tested exhaustively — including the case that matters most:
 * an official Hydra build must never be accepted as an update to the fork.
 */

/** `<major>.<minor>.<patch>-mi.<revision>` */
const FORK_VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)-mi\.(\d+)$/;

export interface ForkVersion {
  major: number;
  minor: number;
  patch: number;
  revision: number;
}

export const parseForkVersion = (version: string): ForkVersion | null => {
  const match = FORK_VERSION_PATTERN.exec(version.trim());
  if (!match) return null;

  const [, major, minor, patch, revision] = match;

  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    revision: Number(revision),
  };
};

export const isForkVersion = (version: string): boolean =>
  parseForkVersion(version) !== null;

/**
 * Orders two fork versions. Returns a negative number when `a` is older than
 * `b`, 0 when equal. Unparsable versions must not be compared with this; the
 * decision below never auto-installs in that case.
 */
export const compareForkVersions = (a: string, b: string): number => {
  const left = parseForkVersion(a);
  const right = parseForkVersion(b);

  if (!left || !right) return 0;

  return (
    left.major - right.major ||
    left.minor - right.minor ||
    left.patch - right.patch ||
    left.revision - right.revision
  );
};

export type UpdateAction = "ignore" | "prompt" | "auto-install";

export interface UpdateDecision {
  action: UpdateAction;
  /** Stable, non-localised reason code; the UI/log layer adds wording. */
  reason:
    | "no-candidate"
    | "not-a-fork-version"
    | "unordered-current-version"
    | "not-newer"
    | "portable-build"
    | "auto-install-enabled"
    | "manual-install";
  version?: string;
}

export interface DecideUpdateInput {
  currentVersion: string;
  candidateVersion: string | null | undefined;
  isPortable: boolean;
  platform: NodeJS.Platform | string;
  /** True when the platform/profile supports replacing the running app. */
  autoInstallAllowed: boolean;
}

export const decideUpdate = ({
  currentVersion,
  candidateVersion,
  isPortable,
  platform,
  autoInstallAllowed,
}: DecideUpdateInput): UpdateDecision => {
  if (!candidateVersion) return { action: "ignore", reason: "no-candidate" };

  const version = candidateVersion.trim();

  // Hard safety rail: a release without our suffix is almost certainly an
  // upstream Hydra build. Installing it would remove fork functionality.
  if (!isForkVersion(version)) {
    return { action: "ignore", reason: "not-a-fork-version", version };
  }

  if (!isForkVersion(currentVersion)) {
    // Running an unbranded build (for example right after an upstream sync):
    // offer the update, but never replace the binary silently.
    return { action: "prompt", reason: "unordered-current-version", version };
  }

  if (compareForkVersions(version, currentVersion) <= 0) {
    return { action: "ignore", reason: "not-newer", version };
  }

  if (isPortable)
    return { action: "ignore", reason: "portable-build", version };

  if (autoInstallAllowed && platform !== "darwin") {
    return { action: "auto-install", reason: "auto-install-enabled", version };
  }

  return { action: "prompt", reason: "manual-install", version };
};
