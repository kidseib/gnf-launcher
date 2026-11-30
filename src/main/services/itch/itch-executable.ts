import path from "node:path";

/**
 * Resolves the launch executable inside an itch install folder.
 *
 * butler's own launcher does target discovery from the upload manifest, which
 * is not available to us without a live daemon. This resolver is the
 * deterministic fallback: filter out tooling, prefer a name that matches the
 * game title, then prefer shallow paths. It never guesses when nothing looks
 * launchable, so a game without a matching executable falls back to the itch
 * app instead of launching the wrong binary.
 */

export interface ItchDirectoryEntry {
  name: string;
  isDirectory: boolean;
}

export interface ItchDirectoryReader {
  readDir(directory: string): Promise<ItchDirectoryEntry[]>;
}

export interface ItchCandidate {
  name: string;
  /** Path relative to the install folder. */
  relativePath: string;
  depth: number;
}

const MAX_ENTRIES_PER_DIRECTORY = 500;
const MAX_DEPTH = 1;

const COMMON_DENY_PATTERNS: readonly RegExp[] = [
  /^unins/i,
  /^uninstall/i,
  /^unitycrashhandler/i,
  /^crashpad/i,
  /^createdump/i,
  /^vc_?redist/i,
  /^vcredist/i,
  /^dxsetup$/i,
  /^dxwebsetup$/i,
  /^dotnet/i,
  /^python/i,
  /^notification_helper$/i,
  /^elevate$/i,
  /^7z/i,
  /^ffmpeg/i,
  /^dxvk/i,
  /^steam_api/i,
  /^steamclient/i,
  /^galaxy_/i,
];

const LINUX_SUFFIXES = [".x86_64", ".x64", ".x86", ".sh", ".appimage", ".bin"];

const MACOS_DENY_SUFFIXES = [".dmg", ".pkg"];

const normalizeName = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .replace(/^the/, "");

export const isLikelyItchExecutable = (
  fileName: string,
  platform: NodeJS.Platform
): boolean => {
  if (COMMON_DENY_PATTERNS.some((pattern) => pattern.test(fileName)))
    return false;

  const lower = fileName.toLowerCase();

  if (platform === "win32") {
    return lower.endsWith(".exe") && !lower.includes("setup");
  }

  if (platform === "darwin") {
    return lower.endsWith(".app");
  }

  if (MACOS_DENY_SUFFIXES.some((suffix) => lower.endsWith(suffix)))
    return false;

  return LINUX_SUFFIXES.some((suffix) => lower.endsWith(suffix));
};

export const scoreItchCandidate = (
  candidate: ItchCandidate,
  gameTitle: string,
  platform: NodeJS.Platform
): number => {
  if (!isLikelyItchExecutable(candidate.name, platform)) return -Infinity;

  const lower = candidate.name.toLowerCase();
  const title = normalizeName(gameTitle);
  const base = normalizeName(path.parse(candidate.name).name);

  let score = 10 - candidate.depth * 10;

  if (title.length > 0) {
    if (base === title) score += 60;
    else if (base.includes(title) || title.includes(base)) score += 40;
  }

  if (platform === "linux") {
    if (lower.endsWith(".x86_64")) score += 12;
    else if (lower.endsWith(".sh")) score += 8;
    else if (lower.endsWith(".appimage")) score += 4;
  }

  // Prefer the shortest plausible name when nothing else separates candidates.
  score += 1 / (1 + candidate.name.length);

  return score;
};

export const selectItchExecutable = (
  candidates: readonly ItchCandidate[],
  gameTitle: string,
  platform: NodeJS.Platform
): ItchCandidate | null => {
  let best: ItchCandidate | null = null;
  let bestScore = -Infinity;

  for (const candidate of candidates) {
    const score = scoreItchCandidate(candidate, gameTitle, platform);
    if (score === -Infinity) continue;

    if (
      score > bestScore ||
      (score === bestScore &&
        best !== null &&
        candidate.relativePath.localeCompare(best.relativePath) < 0)
    ) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
};

const collectCandidates = async (
  reader: ItchDirectoryReader,
  installFolder: string,
  relativeDirectory: string,
  depth: number,
  collected: ItchCandidate[]
): Promise<void> => {
  const entries = await reader.readDir(
    relativeDirectory.length > 0
      ? path.join(installFolder, relativeDirectory)
      : installFolder
  );

  const directories: string[] = [];

  for (const entry of entries.slice(0, MAX_ENTRIES_PER_DIRECTORY)) {
    const relativePath =
      relativeDirectory.length > 0
        ? path.join(relativeDirectory, entry.name)
        : entry.name;

    if (entry.isDirectory) {
      directories.push(relativePath);
      continue;
    }

    collected.push({ name: entry.name, relativePath, depth });
  }

  if (depth >= MAX_DEPTH) return;

  for (const directory of directories.slice(0, MAX_ENTRIES_PER_DIRECTORY)) {
    await collectCandidates(
      reader,
      installFolder,
      directory,
      depth + 1,
      collected
    );
  }
};

/** Returns the absolute path of the best launch candidate, or null. */
export const resolveItchExecutable = async (options: {
  installFolder: string;
  gameTitle: string;
  platform: NodeJS.Platform;
  reader: ItchDirectoryReader;
}): Promise<string | null> => {
  const collected: ItchCandidate[] = [];

  try {
    await collectCandidates(
      options.reader,
      options.installFolder,
      "",
      0,
      collected
    );
  } catch {
    return null;
  }

  const selected = selectItchExecutable(
    collected,
    options.gameTitle,
    options.platform
  );

  return selected
    ? path.join(options.installFolder, selected.relativePath)
    : null;
};
