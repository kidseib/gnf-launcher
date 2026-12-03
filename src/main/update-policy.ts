/**
 * Update policy for GNF Launcher.
 *
 * Pure functions only: no Electron, no filesystem, no network. This is the
 * single place that decides whether an update may be offered or installed, so
 * it can be tested exhaustively — including the cases that matter most:
 * an official Hydra build must never be accepted as an update, and a GNF
 * release must not be mistaken for a downgrade when the installation still
 * runs the legacy `4.4.2-mi.N` line.
 */

import {
  compareProductVersions,
  isGnfPrerelease,
  isGnfVersion,
  isLegacyForkVersion,
} from "../shared/version-scheme.js";

export type UpdateAction = "ignore" | "prompt" | "auto-install";

export interface UpdateDecision {
  action: UpdateAction;
  /** Stable, non-localised reason code; the UI/log layer adds wording. */
  reason:
    | "no-candidate"
    | "not-a-gnf-version"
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

  // Hard safety rail: only our two product lines are installable. A bare
  // upstream release ("4.4.2", "5.0.0") or a foreign suffix is refused, so a
  // misconfigured feed cannot replace GNF with official Hydra (or the reverse).
  if (!isGnfVersion(version) && !isLegacyForkVersion(version)) {
    return { action: "ignore", reason: "not-a-gnf-version", version };
  }

  if (!isGnfVersion(currentVersion) && !isLegacyForkVersion(currentVersion)) {
    // Running an unbranded build (for example right after an upstream sync):
    // offer the update, but never replace the binary silently.
    return { action: "prompt", reason: "unordered-current-version", version };
  }

  const order = compareProductVersions(version, currentVersion);
  if (order === null || order <= 0) {
    return { action: "ignore", reason: "not-newer", version };
  }

  if (isPortable) {
    return { action: "ignore", reason: "portable-build", version };
  }

  if (autoInstallAllowed && platform !== "darwin") {
    return { action: "auto-install", reason: "auto-install-enabled", version };
  }

  return { action: "prompt", reason: "manual-install", version };
};

/**
 * electron-updater normally hides candidates that order below the running
 * version. The first GNF beta (`1.0.0-beta.1`) is an intentional epoch jump
 * from `4.4.2-mi.19`, so the updater must be allowed to see it once. The
 * policy above still gates the decision; this only opens the door so the
 * candidate can reach it. After the move to GNF the flag is off again.
 */
export const shouldAllowDowngrade = (currentVersion: string): boolean =>
  !isGnfVersion(currentVersion);

/**
 * A beta installation keeps receiving prereleases. A legacy installation
 * needs them enabled to see the first GNF beta; a future GNF stable build
 * stops receiving prereleases unless the product opts back in.
 */
export const shouldAllowPrerelease = (currentVersion: string): boolean =>
  !isGnfVersion(currentVersion) || isGnfPrerelease(currentVersion);

/**
 * electron-updater derives a prerelease tag's channel from the version and
 * looks for `<channel>.yml` in the GitHub release. The beta line must therefore
 * use the standard `beta` channel (not a custom name) and a stable GNF build
 * must move back to `latest`.
 */
export const getUpdateChannel = (currentVersion: string): string => {
  if (isGnfVersion(currentVersion) && !isGnfPrerelease(currentVersion)) {
    return "latest";
  }
  return "beta";
};
