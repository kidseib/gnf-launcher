/* eslint-disable @typescript-eslint/no-explicit-any */
import gogManifest from "../../resources/plugins/gog-provider/manifest.json";
import itchManifest from "../../resources/plugins/itch-provider/manifest.json";
import recompManifest from "../../resources/plugins/recomplauncher-provider/manifest.json";

const CDN = "https://cdn.cloudflare.steamstatic.com/steam/apps";

const avatarSvg = encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#7B2CFF"/>
      <stop offset="0.55" stop-color="#2F45C9"/>
      <stop offset="1" stop-color="#FF2D9B"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="22" fill="url(#g)"/>
  <path d="M32 35h38v9H43l-7 7v28l7 7h28v9H36l-9-9V44zm48 0h14l10 10v15h-9V49l-6-6H80zm13 50h9v14l-10 10H78v-9h13l6-6z" fill="#E9F2FF" opacity=".9"/>
  <text x="64" y="112" font-family="monospace" font-size="16" font-weight="700" fill="#E9F2FF" text-anchor="middle" opacity=".65">404</text>
</svg>`);

const user = {
  id: "qa-user",
  username: "404found",
  email: null,
  displayName: "404found",
  profileImageUrl: `data:image/svg+xml,${avatarSvg}`,
  backgroundImageUrl: null,
  profileVisibility: "PUBLIC",
  allowCloudGifts: true,
  souvenirsVisibility: "PUBLIC",
  screenshotsVisibility: "PUBLIC",
  screenshotCommentsPolicy: "EVERYONE",
  bio: "QA fixture profile.",
  workwondersJwt: "",
  subscription: null,
  karma: 404,
};

const catalogueSeed = [
  {
    appId: 1145360,
    title: "Hades",
    playSeconds: 44 * 3600,
    lastPlayed: "2026-12-03T20:15:00.000Z",
    favorite: true,
    installed: true,
  },
  {
    appId: 1091500,
    title: "Cyberpunk 2077",
    playSeconds: 31 * 3600,
    lastPlayed: "2026-12-02T18:40:00.000Z",
    favorite: true,
    installed: true,
  },
  {
    appId: 1245620,
    title: "Elden Ring",
    playSeconds: 67 * 3600,
    lastPlayed: "2026-11-30T22:05:00.000Z",
    favorite: false,
    installed: true,
  },
  {
    appId: 367520,
    title: "Hollow Knight",
    playSeconds: 22 * 3600,
    lastPlayed: "2026-11-29T19:30:00.000Z",
    favorite: false,
    installed: true,
  },
  {
    appId: 413150,
    title: "Stardew Valley",
    playSeconds: 58 * 3600,
    lastPlayed: "2026-11-24T17:10:00.000Z",
    favorite: true,
    installed: false,
  },
  {
    appId: 1086940,
    title: "Baldur's Gate 3",
    playSeconds: 81 * 3600,
    lastPlayed: "2026-11-20T21:00:00.000Z",
    favorite: false,
    installed: true,
  },
  {
    appId: 292030,
    title: "The Witcher 3: Wild Hunt",
    playSeconds: 96 * 3600,
    lastPlayed: "2026-11-16T20:20:00.000Z",
    favorite: true,
    installed: true,
  },
  {
    appId: 620,
    title: "Portal 2",
    playSeconds: 12 * 3600,
    lastPlayed: "2026-11-10T18:20:00.000Z",
    favorite: false,
    installed: true,
    unlockedAchievementCount: 12,
    achievementCount: 20,
  },
];

const makeAssets = (appId: number, title: string) => ({
  objectId: String(appId),
  shop: "steam",
  title,
  iconUrl: `${CDN}/${appId}/header.jpg`,
  libraryHeroImageUrl: `${CDN}/${appId}/library_hero.jpg`,
  libraryImageUrl: `${CDN}/${appId}/library_600x900.jpg`,
  logoImageUrl: `${CDN}/${appId}/logo.png`,
  logoPosition: "center",
  coverImageUrl: `${CDN}/${appId}/header.jpg`,
  downloadSources: ["Steam"],
  images: {},
});

const showActiveDownloads = location.search.includes("qa-downloads=active");
const showCustomHero = location.search.includes("qa-custom-hero");

const activeDownloads: Record<number, Record<string, unknown>> = {
  1145360: {
    shop: "steam",
    objectId: "1145360",
    uri: "magnet:?xt=urn:btih:gnf-hades",
    folderName: "Hades",
    downloadPath: "/games/Hades",
    progress: 0.63,
    downloader: 1,
    bytesDownloaded: 8_214_937_600,
    fileSize: 13_035_681_024,
    shouldSeed: true,
    status: "active",
    queued: false,
    timestamp: Date.now() - 8 * 60 * 1000,
    extracting: false,
    automaticallyExtract: false,
    automaticallyDeleteArchiveFiles: false,
    hasInstaller: false,
  },
  413150: {
    shop: "steam",
    objectId: "413150",
    uri: "magnet:?xt=urn:btih:gnf-stardew",
    folderName: "Stardew Valley",
    downloadPath: "/games/Stardew Valley",
    progress: 0.41,
    downloader: 1,
    bytesDownloaded: 224_814_694,
    fileSize: 548_328_520,
    shouldSeed: true,
    status: "paused",
    queued: true,
    timestamp: Date.now() - 3 * 60 * 1000,
    extracting: false,
    automaticallyExtract: false,
    automaticallyDeleteArchiveFiles: false,
    hasInstaller: false,
  },
  292030: {
    shop: "steam",
    objectId: "292030",
    uri: "magnet:?xt=urn:btih:gnf-witcher",
    folderName: "The Witcher 3",
    downloadPath: "/games/The Witcher 3",
    progress: 1,
    downloader: 1,
    bytesDownloaded: 38_654_705_664,
    fileSize: 38_654_705_664,
    shouldSeed: true,
    status: "complete",
    queued: false,
    timestamp: Date.now() - 75 * 60 * 1000,
    extracting: false,
    automaticallyExtract: false,
    automaticallyDeleteArchiveFiles: false,
    hasInstaller: true,
  },
};

const library = catalogueSeed.map((seed) => ({
  ...makeAssets(seed.appId, seed.title),
  customCoverImageUrl: `${CDN}/${seed.appId}/library_600x900.jpg`,
  customHeroImageUrl:
    showCustomHero && seed.appId === 1145360
      ? `${CDN}/271590/library_hero.jpg`
      : undefined,
  id: `steam:${seed.appId}`,
  download: showActiveDownloads ? (activeDownloads[seed.appId] ?? null) : null,
  executablePath: seed.installed ? `/games/${seed.appId}/game` : null,
  installedSizeInBytes: seed.installed ? 24_000_000_000 : null,
  playTimeInSeconds: seed.playSeconds,
  playTimeInMilliseconds: seed.playSeconds * 1000,
  lastTimePlayed: new Date(seed.lastPlayed),
  unlockedAchievementCount: 18,
  achievementCount: 42,
  achievementsPointsEarnedSum: 240,
  favorite: seed.favorite,
  isFavorite: seed.favorite,
  isPinned: false,
  platform: "windows",
}));

const featured = {
  ...makeAssets(1091500, "Cyberpunk 2077"),
  libraryHeroImageUrl: `${CDN}/1091500/library_hero.jpg`,
  logoImageUrl: `${CDN}/1091500/logo.png`,
  description:
    "Night City is an open-world RPG where your choices shape a mercenary's last shot at immortality. Explore districts, build your character and decide who gets to write the ending.",
  uri: "/game/steam/1091500?title=Cyberpunk%202077",
};

const hotCatalogue = [
  catalogueSeed[0],
  catalogueSeed[5],
  catalogueSeed[1],
  catalogueSeed[2],
  catalogueSeed[3],
  catalogueSeed[4],
  catalogueSeed[6],
  catalogueSeed[7],
].map((seed) => ({
  ...makeAssets(seed.appId, seed.title),
  id: `steam:${seed.appId}`,
  genres: ["Action", "RPG"],
  releaseYear: 2020,
  tier: "gold",
  bestReportedTier: "gold",
  protondbSupportBadge: "gold",
  deckCompatibility: "verified",
}));

let installedPlugins = [
  {
    manifest: gogManifest,
    enabled: true,
    trust: "bundled",
    digest: "a".repeat(64),
    installedAt: "2026-11-18T09:12:00.000Z",
    updatedAt: "2026-11-18T09:12:00.000Z",
    directory: "/plugins/gog",
    error: null,
    canRollback: false,
    activeProviders: gogManifest.providers.map((provider) => provider.id),
    settings: {},
  },
  {
    manifest: recompManifest,
    enabled: true,
    trust: "bundled",
    digest: "b".repeat(64),
    installedAt: "2026-11-18T09:12:00.000Z",
    updatedAt: "2026-11-18T09:12:00.000Z",
    directory: "/plugins/recomp",
    error: null,
    canRollback: false,
    activeProviders: recompManifest.providers.map((provider) => provider.id),
    settings: {},
  },
  {
    manifest: itchManifest,
    enabled: true,
    trust: "verified",
    digest: "c".repeat(64),
    installedAt: "2026-11-18T09:12:00.000Z",
    updatedAt: "2026-11-18T09:12:00.000Z",
    directory: "/plugins/itch",
    error: null,
    canRollback: true,
    activeProviders: [],
    settings: {},
  },
];

const pluginRepositories = [
  {
    url: "https://extensions.gnf.games/index.json",
    error: null,
    fetchedAt: "2026-12-04T10:24:00.000Z",
    index: {
      schemaVersion: 1 as const,
      name: "GNF Extensions",
      plugins: [
        {
          id: gogManifest.id,
          name: "GOG Galaxy Provider",
          version: "0.3.0",
          sdkVersion: gogManifest.sdkVersion,
          description:
            "Owned GOG library import, launch and installation through the GOG provider.",
          author: "GamesNotFound",
          permissions: gogManifest.permissions,
          minHydraVersion: "1.0.0-beta.1",
          downloadUrl:
            "https://extensions.gnf.games/plugins/gog-provider-0.3.0.gnfplugin",
          sha256: "d".repeat(64),
          changelog: "Adds catalogue mode and scoped provider ids.",
        },
        {
          id: "gg.gamesnotfound.controller-bridge",
          name: "Controller Bridge",
          version: "1.1.0",
          sdkVersion: 3,
          description:
            "Shared controller profiles and Big Picture shortcuts for living-room play.",
          author: "GamesNotFound",
          permissions: ["library:read", "ui:settings-panel"],
          minHydraVersion: "1.0.0-beta.3",
          downloadUrl:
            "https://extensions.gnf.games/plugins/controller-bridge-1.1.0.gnfplugin",
          sha256: "e".repeat(64),
        },
      ],
    },
  },
];

const activeProviderJobs = showActiveDownloads
  ? [
      {
        id: "provider-job-disco",
        pluginId: "gg.gamesnotfound.gog",
        providerId: "gg.gamesnotfound.gog",
        shop: "gog" as const,
        objectId: "1207658924",
        title: "Disco Elysium",
        action: "install" as const,
        status: "running" as const,
        destination: "/games/Disco Elysium",
        phase: "Downloading game files",
        processedBytes: 4_831_838_208,
        totalBytes: 11_811_356_672,
        speedBytesPerSecond: 6_291_456,
        etaSeconds: 18 * 60 + 15,
        canPause: true,
        canCancel: true,
        error: null,
        createdAt: "2026-12-04T10:01:00.000Z",
        updatedAt: "2026-12-04T10:12:00.000Z",
        startedAt: "2026-12-04T10:02:00.000Z",
        finishedAt: null,
        fileCount: 0,
      },
    ]
  : [];

const requestedTheme =
  new URLSearchParams(window.location.search).get("qa-theme") === "ember";
const userThemeCss = `
:root {
  --gnf-purple: #ff7a3d;
  --gnf-sapphire: #00a99d;
  --gnf-pink: #ffb340;
  --gnf-content-bg:
    radial-gradient(ellipse 55% 45% at 86% -8%, rgba(255, 122, 61, 0.2), transparent 68%),
    radial-gradient(ellipse 40% 40% at 4% 104%, rgba(0, 169, 157, 0.13), transparent 66%),
    linear-gradient(165deg, #1a0d2b 0%, #0d1724 56%, #081018 100%);
  --gnf-sidebar-bg:
    radial-gradient(ellipse at 0% 0%, rgba(255, 122, 61, 0.17), transparent 54%),
    linear-gradient(168deg, #21101f 0%, #111723 48%, #090d15 100%);
}
.button--primary {
  background: linear-gradient(135deg, #ff7a3d, #ffb340);
  color: #1a0d20;
}
`;

const noop = () => undefined;
const unsubscribe = () => noop;

const saveSyncBackups = [
  {
    id: "backup-night-city-latest",
    createdAt: "2026-12-04T08:42:00.000Z",
    label: "Manual backup",
    fileCount: 6,
    totalBytes: 18_874_368,
    hostname: "steam-deck",
    platform: "linux",
  },
  {
    id: "backup-night-city-prev",
    createdAt: "2026-12-03T22:15:00.000Z",
    label: "Before Patch 2.2",
    fileCount: 6,
    totalBytes: 18_874_368,
    hostname: "steam-deck",
    platform: "linux",
  },
];

const saveSyncOverview = {
  folderPath: "/home/404found/OneDrive/GNF/Saves",
  folderConfigured: true,
  folderAvailable: true,
  folderSuggestions: [
    {
      id: "syncthing-saves",
      provider: "syncthing",
      label: "Syncthing",
      path: "/home/404found/Sync/GNF/Saves",
    },
  ],
  folderProvider: "onedrive",
  masterEnabled: true,
  engineActive: true,
  enabled: true,
  ludusaviName: "Cyberpunk 2077",
  customSavePath: null,
  lastBackupAt: saveSyncBackups[0].createdAt,
  newerBackup: {
    ...saveSyncBackups[0],
    id: "backup-night-city-remote",
    hostname: "living-room-pc",
    platform: "windows",
  },
  backups: saveSyncBackups,
  gameRunning: false,
  nativeCloudWarning: null,
};

const emptySaveSyncOverview = {
  ...saveSyncOverview,
  folderPath: null,
  folderConfigured: false,
  folderAvailable: false,
  folderProvider: null,
  enabled: false,
  lastBackupAt: null,
  newerBackup: null,
  backups: [],
};

const getSaveSyncOverview = () =>
  location.search.includes("qa-save-sync-empty")
    ? emptySaveSyncOverview
    : saveSyncOverview;

// ---------------------------------------------------------------------------
// Achievements QA fixtures (game 620, 20 achievements: 12 unlocked, 8 locked)
// ---------------------------------------------------------------------------

const achievementIcon = (index: number, locked: boolean) => {
  const hue = (index * 37 + 190) % 360;
  const from = locked ? "hsl(220 8% 42%)" : `hsl(${hue} 85% 62%)`;
  const to = locked ? "hsl(220 10% 26%)" : `hsl(${(hue + 48) % 360} 80% 45%)`;

  return `data:image/svg+xml,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="18" fill="#0d1020"/>
  <circle cx="64" cy="64" r="40" fill="url(#g)"/>
  <path d="M45 65l13 13 25-27" fill="none" stroke="#0b0f18" stroke-width="10"
    stroke-linecap="round" stroke-linejoin="round"/>
</svg>`)}`;
};

const achievementSouvenir = (index: number) => {
  const hue = (index * 37 + 190) % 360;

  return `data:image/svg+xml,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
  <defs>
    <linearGradient id="s" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="hsl(${hue} 70% 32%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 60) % 360} 60% 12%)"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" fill="url(#s)"/>
  <circle cx="470" cy="110" r="80" fill="rgba(255,255,255,0.16)"/>
  <circle cx="180" cy="280" r="120" fill="rgba(0,0,0,0.22)"/>
  <text x="48" y="310" font-family="sans-serif" font-size="30" font-weight="700"
    fill="rgba(255,255,255,0.82)">QA SOUVENIR</text>
</svg>`)}`;
};

// Port 9 refuses at once, so the panel reaches its error state quickly.
const missingSouvenir = "http://127.0.0.1:9/qa-missing-souvenir.png";

const LONG_ACHIEVEMENT_DESCRIPTION =
  "Finish the chamber without portals, without stepping in goo and without " +
  "using a single excursion funnel. The long route is the only route here, " +
  "and every corner is watched by a turret that will not miss twice. Read the " +
  "paint on the walls, use the faith plates in the order the arrows suggest, " +
  "and keep the companion cube off the floor until the very last relay is " +
  "powered. If you drop the cube, or if a single turret sees you for more " +
  "than half a second, the test restarts from the beginning.";

interface AchievementSeed {
  name: string;
  title: string;
  description: string;
  unlocked: boolean;
  percentage: number;
  points: number;
  hidden?: boolean;
}

const achievementSeed: AchievementSeed[] = [
  {
    name: "ACH_WAKE_UP",
    title: "Wake Up",
    description: "Complete the first test chamber.",
    unlocked: true,
    percentage: 78.4,
    points: 10,
  },
  {
    name: "ACH_HIGH_FIVE",
    title: "High Five",
    description: "Give a turret a hug.",
    unlocked: true,
    percentage: 41.2,
    points: 15,
  },
  {
    name: "ACH_FRIENDLY_FIRE",
    title: "Friendly Fire",
    description: "Use a turret to destroy another turret.",
    unlocked: true,
    percentage: 33.9,
    points: 15,
  },
  {
    name: "ACH_PIT_BOSS",
    title: "Pit Boss",
    description: "Survive the goo pit without a scratch.",
    unlocked: true,
    percentage: 22.7,
    points: 20,
  },
  {
    name: "ACH_BRIDGE_OVER",
    title: "Bridge Over Troubled Water",
    description: "Cross the excursion funnel bridge.",
    unlocked: true,
    percentage: 19.5,
    points: 20,
  },
  {
    name: "ACH_DOUBLE_JUMP",
    title: "Double Jump",
    description: "Bounce on two faith plates in one arc.",
    unlocked: true,
    percentage: 15.8,
    points: 20,
  },
  {
    name: "ACH_LASER_SHOW",
    title: "Laser Show",
    description: "Redirect a laser through three relays.",
    unlocked: true,
    percentage: 12.3,
    points: 20,
  },
  {
    name: "ACH_CUBE_LOVE",
    title: "Cube Love",
    description: "Bring your companion cube home.",
    unlocked: true,
    percentage: 9.6,
    points: 25,
  },
  {
    name: "ACH_STEAM_PIPE",
    title: "Steam Pipe",
    description: "Clear the steam vent puzzle.",
    unlocked: true,
    percentage: 7.1,
    points: 25,
  },
  {
    name: "ACH_SILENT_RUN",
    title: "Silent Run",
    description: "Finish a chamber without portals.",
    unlocked: true,
    percentage: 4.8,
    points: 30,
  },
  {
    name: "ACH_GEL_MASTER",
    title: "Gel Master",
    description: "Cover 90% of a room in repulsion gel.",
    unlocked: true,
    percentage: 3.2,
    points: 30,
  },
  {
    name: "ACH_SPEED_DEMON",
    title: "Speed Demon",
    description: "Finish a chamber in under 30 seconds.",
    unlocked: true,
    percentage: 1.4,
    points: 40,
  },
  {
    name: "ACH_TURRET_TANGO",
    title: "Turret Tango",
    description: "Dance past ten turrets.",
    unlocked: false,
    percentage: 12,
    points: 20,
  },
  {
    name: "ACH_HARD_LIGHT",
    title: "Hard Light",
    description: "Build a bridge with only light.",
    unlocked: false,
    percentage: 8.4,
    points: 25,
  },
  {
    name: "ACH_OVERGROWN",
    title: "Overgrown",
    description: "Find the hidden garden.",
    unlocked: false,
    percentage: 5.5,
    points: 25,
    hidden: true,
  },
  {
    name: "ACH_BOX_OF_ROCKS",
    title: "Box of Rocks",
    description: "Ship the box of rocks.",
    unlocked: false,
    percentage: 4.4,
    points: 25,
  },
  {
    name: "ACH_NEW_FRIEND",
    title: "New Friend",
    description: "Keep the cube to the end.",
    unlocked: false,
    percentage: 3,
    points: 30,
  },
  {
    name: "ACH_PORTAL_FLUID",
    title: "Portal Fluid",
    description: "Paint every surface.",
    unlocked: false,
    percentage: 2.2,
    points: 30,
  },
  {
    name: "ACH_END_CREDITS",
    title: "End Credits",
    description: "Watch the credits to the end.",
    unlocked: false,
    percentage: 1.1,
    points: 40,
  },
  {
    name: "ACH_PERFECT_TEN",
    title: "Perfect Ten",
    description: "Unlock every other achievement.",
    unlocked: false,
    percentage: 0.4,
    points: 50,
  },
];

const achievementsVariant = new URLSearchParams(window.location.search).get(
  "qa-achievements"
);

const buildAchievements = (): Record<string, unknown>[] => {
  if (achievementsVariant === "empty") return [];

  const buildOne = (seed: AchievementSeed, index: number) => ({
    name: seed.name,
    displayName: seed.title,
    description: seed.description,
    hidden: seed.hidden ?? false,
    icon: achievementIcon(index, !seed.unlocked),
    icongray: achievementIcon(index, true),
    points: seed.points,
    globalUnlockPercentage: seed.percentage,
    unlocked: seed.unlocked,
    unlockTime: seed.unlocked ? Date.UTC(2026, 10, 2 + index, 18, 24, 0) : null,
    imageUrl: seed.unlocked
      ? index === 6
        ? missingSouvenir
        : achievementSouvenir(index)
      : null,
  });

  if (achievementsVariant === "long") {
    const [first] = achievementSeed;
    return [
      buildOne(
        {
          ...first,
          title: "The Long Way Around",
          description: LONG_ACHIEVEMENT_DESCRIPTION,
        },
        0
      ),
    ];
  }

  return achievementSeed.map(buildOne);
};

const achievementHero = `data:image/svg+xml,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400">
  <defs>
    <linearGradient id="h" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#1c2a4a"/>
      <stop offset="0.55" stop-color="#2b1d45"/>
      <stop offset="1" stop-color="#0b0d17"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="400" fill="url(#h)"/>
  <circle cx="1280" cy="90" r="210" fill="rgba(120,180,255,0.14)"/>
  <circle cx="380" cy="330" r="240" fill="rgba(255,120,200,0.10)"/>
</svg>`)}`;

const achievementAssets = {
  objectId: "620",
  shop: "steam",
  title: "Portal 2",
  iconUrl: null,
  libraryHeroImageUrl: achievementHero,
  libraryImageUrl: null,
  logoImageUrl: null,
  logoPosition: null,
  coverImageUrl: null,
  downloadSources: [],
  images: {},
};

const achievementShopDetails = {
  objectId: "620",
  name: "Portal 2",
  type: "game",
  content_descriptors: { ids: [] },
  assets: achievementAssets,
};

const api: Record<string, any> = {
  platform: "linux",
  hasNativeWindowDecorations: false,
  isWayland: false,
  getVersion: async () => "1.0.0-beta.7",
  isStaging: async () => false,
  isMainWindowMaximized: async () => false,
  getMe: async () => user,
  getUserPreferences: async () => ({ language: "en" }),
  updateUserPreferences: noop,
  onUserPreferencesUpdated: () => unsubscribe,
  signOut: async () => undefined,
  updateProfile: async () => user,
  getLibrary: async () => library,
  getHiddenLibrary: async () => [],
  getGamesRunning: async () => [],
  getDownloadPauseWarning: async () => false,
  getRemoteLibrarySyncState: async () => false,
  getDownloadLayoutState: async () => ({
    version: 1,
    queueOrder: [],
    pausedOrder: [],
  }),
  getSteamSyncState: async () => ({
    status: "idle",
    requiresReconnect: false,
  }),
  getFreeSaveSyncOverview: async () => getSaveSyncOverview(),
  selectFreeSaveSyncFolder: async () => getSaveSyncOverview(),
  selectFreeSaveSyncSuggestedFolder: async () => getSaveSyncOverview(),
  selectFreeSaveSyncSavePath: async () => getSaveSyncOverview(),
  clearFreeSaveSyncSavePath: async () => getSaveSyncOverview(),
  openFreeSaveSyncFolder: async () => undefined,
  createFreeSaveSyncBackup: async () => getSaveSyncOverview(),
  restoreFreeSaveSyncBackup: async () => getSaveSyncOverview(),
  deleteFreeSaveSyncBackup: async () => getSaveSyncOverview(),
  setFreeSaveSyncEnabled: async () => ({
    ...getSaveSyncOverview(),
    enabled: !getSaveSyncOverview().enabled,
  }),
  getSaveSyncDashboard: async () => ({
    enabled: true,
    engineActive: true,
    legacyRetired: false,
    pluginActive: false,
    folderPath: saveSyncOverview.folderPath,
    folderConfigured: true,
    folderAvailable: true,
    folderProvider: "onedrive",
    folderSuggestions: saveSyncOverview.folderSuggestions,
    enabledGameCount: 1,
    games: [
      {
        shop: "steam",
        objectId: "1091500",
        title: "Cyberpunk 2077",
        enabled: true,
        pullBeforeLaunch: false,
        lastBackupAt: saveSyncOverview.lastBackupAt,
        lastRemoteFailure: null,
      },
    ],
  }),
  setSaveSyncMasterEnabled: async () => ({}),
  setSaveSyncGameEnabled: async () => ({}),
  retrySaveSyncGame: async () => ({}),
  resumeSaveSyncBuiltIn: async () => ({}),
  selectSaveSyncFolder: async () => ({}),
  selectSaveSyncSuggestedFolder: async () => ({}),
  testSaveSyncFolder: async () => ({
    ok: true,
    folderPath: saveSyncOverview.folderPath,
    rootPath: "/home/404found/OneDrive/GNF/Saves/Hydra Save Sync",
    provider: "onedrive",
    reason: "ok",
    message: "The folder is reachable and its contents can be read back.",
  }),
  openSaveSyncFolder: async () => undefined,
  getNetworkInterfaces: async () => [
    {
      name: "eth0",
      addresses: ["192.168.1.24", "fe80::1"],
    },
  ],
  reconcileSteamSyncRun: async () => undefined,
  getEpicConnection: async () => ({
    hydraLoggedIn: true,
    hydraUserId: "qa-user",
    availability: { available: true },
    connection: { connected: false },
    verification: "confirmed",
    sessionState: "ready",
    operation: null,
  }),
  getEpicSyncState: async () => ({ status: "idle" }),
  getRecompLauncherLibraryStatus: async () => ({
    found: false,
    path: null,
    gameCount: 0,
  }),
  hasStoredItchApiKey: async () => false,
  getActiveClassicsImport: async () => null,
  getActiveRetroArchImport: async () => null,
  getRandomGame: async () => ({ title: "Hades", objectId: "1145360" }),
  getLocalNotificationsCount: async () => 0,
  getHydraDeckyPluginInfo: async () => ({
    installed: false,
    version: null,
    outdated: false,
  }),
  checkHomebrewFolderExists: async () => false,
  getPlugins: async () => installedPlugins,
  getCatalogueNames: async () => [],
  setPluginEnabled: async (pluginId: string, enabled: boolean) => {
    installedPlugins = installedPlugins.map((plugin) =>
      plugin.manifest.id === pluginId ? { ...plugin, enabled } : plugin
    );
  },
  getPluginUnsignedSetting: async () => false,
  getPluginRepositories: async () => pluginRepositories,
  getTrustedPluginKeys: async () => [],
  listPluginProviderJobs: async () => activeProviderJobs,
  getGameShopDetails: async (objectId: string) =>
    objectId === "620" ? achievementShopDetails : null,
  getGameAssets: async (objectId: string) =>
    objectId === "620" ? achievementAssets : null,
  getGameByObjectId: async (_shop: string, objectId: string) =>
    library.find((game) => game.objectId === objectId) ?? null,
  getUnlockedAchievements: async (objectId: string) => {
    if (objectId !== "620") return [];
    // The remote call fails the way a signed-out or offline client sees it.
    if (achievementsVariant === "error") {
      throw new Error("401 auth/invalid-token");
    }
    return buildAchievements();
  },
  getGameStats: async () => ({
    downloadCount: 184_000,
    playerCount: 2_300,
    averageScore: 4.6,
  }),
  openGameInstaller: async () => true,
  onPluginsUpdated: () => unsubscribe,
  onPluginProviderJobUpdated: () => unsubscribe,
  onGamesRunning: () => unsubscribe,
  onSeedingStatus: () => unsubscribe,
  onExtractionComplete: () => unsubscribe,
  onExtractionProgress: () => unsubscribe,
  onExtractionFailed: () => unsubscribe,
  onSignIn: () => unsubscribe,
  onSignOut: () => unsubscribe,
  onLibraryBatchComplete: () => unsubscribe,
  onDownloadsUpdated: () => unsubscribe,
  onDownloadProgress: () => unsubscribe,
  onHardDelete: () => unsubscribe,
  onNavigate: () => unsubscribe,
  onCustomThemeUpdated: () => unsubscribe,
  onAchievementUnlocked: () => unsubscribe,
  onArchiveDeletionPrompt: () => unsubscribe,
  onGameInstallerClosed: () => unsubscribe,
  onGameExecutableNotFound: () => unsubscribe,
  onDownloadHalted: () => unsubscribe,
  onCommonRedistProgress: () => unsubscribe,
  onClassicsImportProgress: () => unsubscribe,
  onRetroArchImportProgress: () => unsubscribe,
  onSyncNotificationCount: () => unsubscribe,
  onLocalNotificationCreated: () => unsubscribe,
  onFriendsUpdated: () => unsubscribe,
  onFriendPresence: () => unsubscribe,
  onRemoteLibrarySyncStateChange: () => unsubscribe,
  onOpenAddFriendModal: () => unsubscribe,
  onShowToast: () => unsubscribe,
  onChatMessageSound: () => unsubscribe,
  onMainWindowMaximizeChange: () => unsubscribe,
  leveldb: {
    get: async (key: string) => {
      if (key === "userPreferences") return { language: "en" };
      return null;
    },
    put: async () => undefined,
    del: async () => undefined,
    clear: async () => undefined,
    values: async (sublevel: string) => {
      if (sublevel === "themes" && requestedTheme) {
        return [{ isActive: true, code: userThemeCss }];
      }
      return [];
    },
    iterator: async () => [],
  },
  hydraApi: {
    get: async (path: string) => {
      if (path === "/catalogue/featured") return [featured];
      if (path === "/catalogue/steam/genres") {
        return ["Action", "Adventure", "RPG", "Strategy"];
      }
      if (path === "/catalogue/steam/tags") {
        return { Action: 8, Adventure: 6, RPG: 5, Strategy: 3 };
      }
      if (path.startsWith("/catalogue/")) return hotCatalogue;
      if (path.includes("/integrations/steam")) {
        return {
          connected: false,
          snapshotPreserved: false,
          latestSyncRun: null,
        };
      }
      if (path.includes("/integrations/retroachievements")) {
        return { connected: false };
      }
      if (path.includes("/notifications/count")) return { count: 0 };
      if (path.includes("/friends")) {
        return { friends: [], onlineFriends: 3, totalFriends: 12 };
      }
      if (path.includes("/blocks")) return { blocks: [] };
      if (path.includes("friend-requests")) return [];
      return [];
    },
    post: async (path: string) => {
      if (path === "/catalogue/search") {
        if (location.search.includes("qa-catalogue-error")) {
          throw new Error("The catalogue service is unavailable.");
        }
        if (location.search.includes("qa-catalogue-loading")) {
          await new Promise((resolve) => setTimeout(resolve, 1800));
        }
        return { edges: hotCatalogue, count: hotCatalogue.length };
      }
      return {};
    },
    delete: async () => undefined,
  },
};

const electron = new Proxy(api, {
  get(target, property) {
    if (property in target) return target[property as string];
    if (typeof property === "string" && property.startsWith("on")) {
      return () => unsubscribe;
    }
    return async () => undefined;
  },
});

Object.defineProperty(window, "electron", {
  configurable: true,
  value: electron,
});

window.localStorage.setItem("userDetails", JSON.stringify(user));
