/**
 * The official website of every source GNF can show by name.
 *
 * This is the only place a source name becomes a link. A new source is one
 * entry here; everywhere that draws a source name asks this table, so no
 * surface can keep an old address. A name that is not in the table is plain
 * text: GNF never falls back to a feed URL or a plugin page.
 */

export const SOURCE_SITES: Readonly<Record<string, string>> = {
  fitgirl: "https://fitgirl.site",
  fitgirlrepacks: "https://fitgirl.site",
  dodi: "https://dodi-repacks.site",
  dodirepacks: "https://dodi-repacks.site",
  steam: "https://store.steampowered.com",
  steamrip: "https://steamrip.com",
  gog: "https://gog.com",
  gogcom: "https://gog.com",
  epic: "https://store.epicgames.com",
  epicgames: "https://store.epicgames.com",
  epicgamesstore: "https://store.epicgames.com",
  itch: "https://itch.io",
  itch_io: "https://itch.io",
  itchio: "https://itch.io",
  amazon: "https://gaming.amazon.com",
  amazongames: "https://gaming.amazon.com",
  primegaming: "https://gaming.amazon.com",
  humble: "https://www.humblebundle.com",
  humblebundle: "https://www.humblebundle.com",
  ubisoft: "https://store.ubisoft.com",
  ubisoftconnect: "https://store.ubisoft.com",
  uplay: "https://store.ubisoft.com",
  ea: "https://www.ea.com",
  eaapp: "https://www.ea.com",
  origin: "https://www.ea.com",
  battlenet: "https://shop.battle.net",
  blizzard: "https://shop.battle.net",
  xbox: "https://www.xbox.com",
  microsoftstore: "https://www.xbox.com",
  rockstar: "https://store.rockstargames.com",
  rockstargames: "https://store.rockstargames.com",
  recomp: "https://recomplauncher.com",
  recomplauncher: "https://recomplauncher.com",
  recomplaunchercom: "https://recomplauncher.com",
};

const normalizeSourceName = (name: string) =>
  name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "")
    .trim();

/**
 * Returns the official site for a source name, or null when the source has no
 * known website. Callers must render plain text for null.
 */
export const getSourceWebsite = (
  name: string | null | undefined
): string | null => {
  if (typeof name !== "string") return null;
  const normalized = normalizeSourceName(name);
  if (normalized.length === 0) return null;
  return SOURCE_SITES[normalized] ?? null;
};
