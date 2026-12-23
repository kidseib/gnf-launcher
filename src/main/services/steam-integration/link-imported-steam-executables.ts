import path from "node:path";
import { findGameExecutableInFolder } from "@main/helpers/find-game-executable";
import { updateGameExecutablePath } from "@main/helpers/update-executable-path";
import { gamesSublevel, levelKeys } from "@main/level";
import type { Game } from "@types";
import { runAutomaticCloudSaveSync } from "../cloud-save";
import { clearMissingExecutables } from "../clear-missing-executables";
import { trackAchievementBatchGame } from "../achievements/achievement-batch-games";
import { updateGameRecord } from "../game-record-updater";
import { GameExecutables } from "../game-executables";
import { steamSyncLogger } from "../logger";
import {
  resolveSteamAppExecutable,
  resolveSteamAppLaunchExecutables,
  type SteamAppInfo,
} from "./steam-app-info-core";
import { getSteamLibraryFolders } from "../steam";
import { getSteamAppInstallDirectories } from "./steam-installation";
import {
  findInstalledSteamApp,
  isPathInsideSteamInstallDirectory,
  isStaleSteamLibraryExecutable,
} from "./steam-installation-core";
import { loadSteamAppInfo } from "./steam-launch-executables";

export type SteamExecutableLinkProgress = (
  processed: number,
  total: number
) => void;

type GameWithManualExecutable = Game & {
  manualExecutablePath?: string | null;
};

export interface SteamExecutableLinkOptions {
  isCancelled?: () => boolean;
}

export interface SteamExecutableLinkOutcome {
  linked: string[];
  cleared: number;
  changed(): boolean;
}

const createLinkOutcome = (
  linked: string[],
  cleared: number
): SteamExecutableLinkOutcome => ({
  linked,
  cleared,
  changed: () => cleared > 0 || linked.length > 0,
});

const loadExecutableCatalogue = (forceRetry = true) =>
  GameExecutables.ensureLoaded(forceRetry).catch(() => false);

const isSteamGame = (game: Game | undefined): game is Game =>
  game?.shop === "steam" && game.isDeleted !== true;

const isLinkCandidate = (game: Game): boolean =>
  isSteamGame(game) && !game.executablePath;

const isManualExecutable = (game: Game, executable: string) =>
  (game as GameWithManualExecutable).manualExecutablePath === executable;

const sameFile = (left: string, right: string) => {
  const normalize = (value: string) => {
    const slashed = value.replaceAll("\\", "/");
    return process.platform === "win32" ? slashed.toLowerCase() : slashed;
  };

  return normalize(left) === normalize(right);
};

const findSteamGameExecutable = async (
  objectId: string,
  installDirectory: string,
  appInfos: Map<string, SteamAppInfo>,
  hasCatalogue: boolean
) => {
  const appInfo = appInfos.get(objectId);
  const launchExecutable = appInfo
    ? await resolveSteamAppExecutable(appInfo, installDirectory)
    : null;

  if (launchExecutable) {
    return { executablePath: launchExecutable, source: "appinfo" };
  }

  const catalogueExecutables = hasCatalogue
    ? GameExecutables.getExecutablesForGame(objectId)
    : null;
  if (!catalogueExecutables?.length) return null;

  const catalogueExecutable = await findGameExecutableInFolder(
    installDirectory,
    catalogueExecutables
  );

  return catalogueExecutable
    ? { executablePath: catalogueExecutable, source: "catalogue" }
    : null;
};

const isGuessedExecutable = (objectId: string, executablePath: string) => {
  const name = path.basename(executablePath).toLowerCase();
  const known = GameExecutables.getExecutablesForGame(objectId);

  return known?.some((entry) => entry.exe.toLowerCase() === name) ?? false;
};

const steamExecutableFor = async (
  objectId: string,
  current: string,
  installDirectory: string,
  appInfos: Map<string, SteamAppInfo>
): Promise<string | null> => {
  if (!isPathInsideSteamInstallDirectory(current, installDirectory)) {
    return null;
  }

  const info = appInfos.get(objectId);
  if (!info) return null;

  const launch = await resolveSteamAppLaunchExecutables(info, installDirectory);
  const best = launch[0];
  if (!best) return null;
  if (launch.some((candidate) => sameFile(candidate, current))) return null;

  return best;
};

const linkExecutable = async (
  candidate: Game,
  executablePath: string,
  previous: string | null
) => {
  const gameKey = levelKeys.game(candidate.shop, candidate.objectId);
  let didLink = false;

  const updatedGame = await updateGameRecord(gameKey, (game) => {
    if (game.isDeleted || game.shop !== "steam") return {};
    if ((game.executablePath ?? null) !== previous) return {};

    const manualPath = (game as GameWithManualExecutable).manualExecutablePath;
    if (previous === null) {
      if (manualPath) return {};
    } else if (manualPath === previous) {
      return {};
    }

    didLink = true;
    return updateGameExecutablePath(game, executablePath);
  });

  if (!didLink || !updatedGame) return false;

  trackAchievementBatchGame(gameKey);

  void runAutomaticCloudSaveSync(
    candidate.objectId,
    candidate.shop,
    "environment-changed"
  ).catch((error) => {
    steamSyncLogger.error(
      `Failed to sync cloud saves after linking Steam executable ${candidate.objectId}`,
      error
    );
  });

  return true;
};

const linkCandidate = async (
  game: Game,
  installDirectory: string,
  appInfos: Map<string, SteamAppInfo>,
  hasCatalogue: boolean
) => {
  const match = await findSteamGameExecutable(
    game.objectId,
    installDirectory,
    appInfos,
    hasCatalogue
  );

  if (!match || !(await linkExecutable(game, match.executablePath, null))) {
    return false;
  }

  steamSyncLogger.log(
    `Linked ${match.source} executable for Steam game ${game.objectId}: ${match.executablePath}`
  );
  return true;
};

const correctCandidate = async (
  game: Game,
  current: string,
  installDirectory: string,
  appInfos: Map<string, SteamAppInfo>
) => {
  if (isManualExecutable(game, current)) return false;

  const steamExecutable = await steamExecutableFor(
    game.objectId,
    current,
    installDirectory,
    appInfos
  );
  if (!steamExecutable) return false;
  if (!isGuessedExecutable(game.objectId, current)) return false;
  if (!(await linkExecutable(game, steamExecutable, current))) return false;

  steamSyncLogger.log(
    `Replaced executable of Steam game ${game.objectId} with Steam's launch executable: ${current} -> ${steamExecutable}`
  );
  return true;
};

export const linkSteamGameExecutable = async (
  steamAppId: string
): Promise<boolean> => {
  try {
    const game = await gamesSublevel.get(levelKeys.game("steam", steamAppId));
    if (!isSteamGame(game) || !isLinkCandidate(game)) return false;

    const installedApp = await findInstalledSteamApp(
      steamAppId,
      await getSteamLibraryFolders().catch(() => [])
    );
    if (!installedApp) return false;

    const [appInfos, hasCatalogue] = await Promise.all([
      loadSteamAppInfo([steamAppId]),
      loadExecutableCatalogue(false),
    ]);

    return await linkCandidate(
      game,
      installedApp.installDirectory,
      appInfos,
      hasCatalogue
    );
  } catch (error) {
    steamSyncLogger.error(
      `Failed to auto-detect Steam executable for ${steamAppId}`,
      error
    );
    return false;
  }
};

const clearStaleSteamExecutable = async (steamAppId: string) => {
  const game = await gamesSublevel.get(levelKeys.game("steam", steamAppId));
  const executablePath = game?.executablePath;

  if (
    !isSteamGame(game) ||
    !executablePath ||
    !(await isStaleSteamLibraryExecutable(
      executablePath,
      await getSteamLibraryFolders().catch(() => [])
    ))
  ) {
    return false;
  }

  let didClear = false;

  await updateGameRecord(levelKeys.game("steam", steamAppId), (current) => {
    if (current.executablePath !== executablePath) return {};

    didClear = true;
    return {
      executablePath: null,
      executablePathUpdatedAt: null,
      installedSizeInBytes: null,
    };
  });

  if (didClear) {
    steamSyncLogger.log(
      `Cleared missing Steam executable for ${steamAppId}: ${executablePath}`
    );
  }

  return didClear;
};

export const refreshSteamGameExecutable = async (
  steamAppId: string
): Promise<boolean> => {
  try {
    const didClear = await clearStaleSteamExecutable(steamAppId);
    const didLink = await linkSteamGameExecutable(steamAppId);

    return didClear || didLink;
  } catch (error) {
    steamSyncLogger.error(
      `Failed to refresh Steam executable for ${steamAppId}`,
      error
    );
    return false;
  }
};

export const linkImportedSteamGameExecutables = async (
  onProgress?: SteamExecutableLinkProgress,
  options: SteamExecutableLinkOptions = {}
): Promise<SteamExecutableLinkOutcome> => {
  const isCancelled = options.isCancelled ?? (() => false);
  let cleared = 0;

  try {
    const steamGames = (await gamesSublevel.iterator().all())
      .map(([, game]) => game)
      .filter(isSteamGame);
    const clearedGames = await clearMissingExecutables(steamGames);
    cleared = clearedGames.length;
    const clearedObjectIds = new Set(clearedGames.map((game) => game.objectId));
    const games = [
      ...steamGames.filter((game) => !clearedObjectIds.has(game.objectId)),
      ...clearedGames,
    ];

    const installDirectories = await getSteamAppInstallDirectories(
      games.map((game) => game.objectId)
    );
    const installed = games.flatMap((game) => {
      const installDirectory = installDirectories.get(game.objectId);
      return installDirectory ? [{ game, installDirectory }] : [];
    });
    const total = installed.length;

    onProgress?.(0, total);
    if (total === 0 || isCancelled()) return createLinkOutcome([], cleared);

    const [appInfos, hasCatalogue] = await Promise.all([
      loadSteamAppInfo(installed.map(({ game }) => game.objectId)),
      loadExecutableCatalogue(),
    ]);

    const work: Array<
      | { kind: "link"; game: Game; installDirectory: string }
      | {
          kind: "correct";
          game: Game;
          installDirectory: string;
          current: string;
          steamExecutable: string;
        }
    > = [];
    for (const { game, installDirectory } of installed) {
      if (isCancelled()) break;

      if (isLinkCandidate(game)) {
        work.push({ kind: "link", game, installDirectory });
        continue;
      }

      const current = game.executablePath;
      if (!current || isManualExecutable(game, current)) continue;

      const steamExecutable = await steamExecutableFor(
        game.objectId,
        current,
        installDirectory,
        appInfos
      );
      if (steamExecutable) {
        work.push({
          kind: "correct",
          game,
          installDirectory,
          current,
          steamExecutable,
        });
      }
    }

    const linked: string[] = [];
    const skipped = total - work.length;
    onProgress?.(skipped, total);

    for (let index = 0; index < work.length; index += 1) {
      if (isCancelled()) break;

      const item = work[index];
      const changed =
        item.kind === "link"
          ? await linkCandidate(
              item.game,
              item.installDirectory,
              appInfos,
              hasCatalogue
            )
          : await correctCandidate(
              item.game,
              item.current,
              item.installDirectory,
              appInfos
            );
      if (changed) linked.push(item.game.objectId);
      onProgress?.(skipped + index + 1, total);
    }

    return createLinkOutcome(linked, cleared);
  } catch (error) {
    steamSyncLogger.error("Failed to auto-detect Steam executables", error);
    return createLinkOutcome([], cleared);
  }
};
