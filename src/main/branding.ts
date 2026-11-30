/**
 * Fork identity for Hydra More Integrations.
 *
 * Rules that must not change without a decision record:
 *  - Never reuse the upstream appId or the upstream update feed. An official
 *    Hydra release must never be installable over this fork (and the reverse),
 *    because that would silently delete every custom feature and could corrupt
 *    the shared profile.
 *  - Versions are ordered: `<upstream>-mi.<n>` (for example `4.4.2-mi.1`), so
 *    an upstream upgrade stays legible and our builds sort after their base.
 */

export const BRAND = {
  appId: "gg.hydra.moreintegrations",
  productName: "Hydra More Integrations",
  /** Upstream identity, kept only to detect/avoid collisions. */
  legacyAppId: "gg.hydralauncher.hydra",
  /** Dedicated profile folder used when a separate profile is requested. */
  userDataFolderName: "HydraMoreIntegrations",
  /** Folders official Hydra may have used for its profile. */
  legacyUserDataFolderNames: ["hydralauncher", "Hydra"],
  update: {
    provider: "github" as const,
    owner: "kidseib",
    repo: "hydra-more-integrations",
    channel: "mi-stable",
  },
} as const;

export type UpdateFeed = {
  provider: "github";
  owner: string;
  repo: string;
  channel: string;
};

export const getUpdateFeed = (): UpdateFeed => ({
  provider: BRAND.update.provider,
  owner: BRAND.update.owner,
  repo: BRAND.update.repo,
  channel: BRAND.update.channel,
});

export const isOfficialUpstreamFeed = (feed: {
  owner?: string;
  repo?: string;
}): boolean =>
  feed.owner?.toLowerCase() === "hydralauncher" &&
  feed.repo?.toLowerCase() === "hydra";
