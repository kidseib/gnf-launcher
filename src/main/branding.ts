/**
 * Product identity for GNF Launcher (GamesNotFound).
 *
 * This is the single source of truth for the brand, the install identity, the
 * profile folder, the update feed and the bundled extensions repository.
 *
 * Rules that must not change without a decision record:
 *  - Never reuse the upstream appId or the upstream update feed. An official
 *    Hydra release must never be installable over GNF (and the reverse),
 *    because that would silently delete custom functionality and could
 *    corrupt the shared profile.
 *  - `appId` stays `gg.hydra.moreintegrations` on purpose. It is the Windows
 *    install/uninstall identity inherited from the pre-GNF fork; keeping it
 *    makes the installer upgrade the existing directory in place instead of
 *    creating a second install. The user-visible identity is the product name
 *    and branding below.
 *  - The profile folder is renamed, but every previous folder name remains in
 *    `legacyUserDataFolderNames` so existing libraries are adopted in place,
 *    never copied or dropped.
 *  - Hydra upstream is tracked separately; `version.upstreamBase` is the base
 *    this line was cut from, not the GNF product version.
 */

export const GNF_COLORS = {
  electricPurple: "#7B2CFF",
  sapphireBlue: "#0B6BFF",
  neonPink: "#FF2D9B",
  midnight: "#0B0D2A",
  iceWhite: "#E9F2FF",
} as const;

import { GNF_NAME, GNF_SHORT_NAME, GNF_TAGLINE } from "../shared/brand.js";

export const BRAND = {
  appId: "gg.hydra.moreintegrations",
  productName: GNF_NAME,
  shortName: GNF_SHORT_NAME,
  company: "GamesNotFound",
  tagline: GNF_TAGLINE,
  colors: GNF_COLORS,
  /** Upstream identity, kept only to detect/avoid collisions. */
  legacyAppId: "gg.hydralauncher.hydra",
  /** Profile folder used for a fresh GNF installation. */
  userDataFolderName: "GNFLauncher",
  /**
   * Folders an existing installation may already own. `HydraMoreIntegrations`
   * is the previous fork line; the other two are official Hydra profiles. They
   * are adopted in place (zero-copy) so libraries, downloads and playtime
   * survive the rename.
   */
  legacyUserDataFolderNames: [
    "HydraMoreIntegrations",
    "hydralauncher",
    "Hydra",
  ],
  /** Portable data folder for new portable builds. */
  portableDataFolderName: "GNF-Portable-Data",
  /** Portable folders already used by earlier builds; adopted in place. */
  legacyPortableDataFolderNames: ["Hydra-Portable-Data"],
  version: {
    /** Product line; Hydra upstream is tracked separately. */
    line: "GNF",
    /**
     * Current product version, plain numeric from 1.0.1 on; keep package.json
     * in sync. Extensions gate on `minHydraVersion 1.0.0-beta.7`, which every
     * newer release satisfies, so signed packages keep installing.
     */
    target: "1.0.2",
    /** Hydra base this fork was cut from (not the GNF version). */
    upstreamBase: "4.4.2",
  },
  extensions: {
    name: "GNF Extensions",
    /**
     * Preconfigured signed plugin repository. Free static hosting on GitHub;
     * the index and the package are immutable per version.
     */
    repositoryUrl:
      "https://raw.githubusercontent.com/kidseib/gnf-extensions/main/index.json",
    /**
     * Official publisher key ring. The private keys are never embedded or
     * committed. A rotation adds the new key as active and keeps the old key
     * as legacy until existing installs have moved; a retired key remains for
     * installed packages and approved rollbacks but cannot sign new versions.
     */
    publishers: [
      {
        keyId: "gg.gamesnotfound.extensions",
        publicKeyPem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAgYEh4IsoWMnYADI97DmU+WfWHo6cysTktoYv6zneMMo=
-----END PUBLIC KEY-----
`,
        status: "legacy" as const,
        /** Last package version published under the original key. */
        maxPackageVersion: "1.0.1" as const,
      },
      {
        keyId: "gg.gamesnotfound.extensions.2026",
        publicKeyPem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAG+N+uNk2n89IR5Uk9TuYUgdtuekuyvLgmzMSwraf+yk=
-----END PUBLIC KEY-----
`,
        status: "active" as const,
      },
    ],
  },
  links: {
    repository: "https://github.com/kidseib/gnf-launcher",
    issues: "https://github.com/kidseib/gnf-launcher/issues",
    upstream: "https://github.com/hydralauncher/hydra",
  },
  update: {
    provider: "github" as const,
    owner: "kidseib",
    repo: "gnf-launcher",
    /**
     * electron-updater channel. A plain numeric version has no prerelease tag,
     * so the updater reads `latest.yml`; the retired beta installs keep their
     * own `beta` feed and are never offered this build automatically.
     */
    channel: "latest",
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
