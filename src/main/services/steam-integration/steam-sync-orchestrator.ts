import { db, gamesSublevel, levelKeys } from "@main/level";
import { isSteamReconnectRequired } from "@shared";
import { updateGameRecord } from "../game-record-updater";
import { HydraApi } from "../hydra-api";
import { mergeWithRemoteGames } from "../library-sync";
import { steamSyncLogger } from "../logger";
import { WindowManager } from "../window-manager";
import type {
  SteamIntegrationStatus,
  SteamGameSyncPayload,
  SteamSourceAchievement,
  SteamSourceLibraryGame,
  SteamSnapshotPayload,
  SteamSyncFinishedPayload,
  SteamSyncRunStatus,
  SteamSyncOrigin,
  SteamSyncState,
  UnlockedAchievement,
} from "@types";
import {
  isSkippedSteamLibraryTitle,
  parseSteamSourceAchievements,
  parseSteamSourceLibrary,
} from "./steam-source-payload";
import {
  getSteamSourceHttpStatus,
  isSteamPrivateProfilePayload,
  isSteamSourceAchievementSkippable,
  isSteamSourceLibraryFatal,
  isSteamSourceRateLimited,
  isSteamSyncConflict,
  withSteamSourceRetry,
  isSteamRateLimitStatus,
} from "./steam-source-retry";
import {
  SteamAccountMismatchError,
  SteamLocalLibraryError,
  SteamPrivateProfileError,
  SteamSessionRequiredError,
  SteamSyncAbortedError,
  SteamSyncInProgressError,
  SteamSyncRunNotPendingError,
  SteamWebApiHttpError,
  isSteamSyncAbortError,
} from "./steam-sync-errors";
import type { SteamWebApiToken } from "./steam-store-session-config";
import {
  getSteamWebApiToken,
  hasSteamStoreSessionCookie,
  readSteamCommunitySession,
  type SteamCommunitySession,
} from "./steam-store-session";
import {
  catalogueFromSteamSchema,
  fetchSteamCommunityPlayerAchievements,
  shouldFetchSteamCommunityAchievements,
} from "./steam-community-achievements";
import {
  AchievementMemoryStore,
  mergePersistedAchievementTotals,
  withSteamAchievementCatalogue,
} from "../achievements/achievement-memory-store";
import { mergeUnlockedAchievementLists } from "../achievements/merge-unlocked-achievements";
import { UnlockedAchievementsCache } from "../achievements/unlocked-achievements-cache";
import {
  fetchSteamFamilyGroupForUser,
  fetchSteamFamilyPlaytimeSummary,
  fetchSteamGameAchievementSchema,
  fetchSteamLastPlayedTimes,
  fetchSteamOwnedGames,
  fetchSteamOwnedGame,
  fetchSteamSharedLibraryApps,
} from "./steam-web-api";
import {
  countSteamFamilyPlaytimeEntries,
  mergeSteamFamilyPlaytimeMaps,
  mergeSteamOwnedAndFamilyGames,
  parseSteamFamilyGroupId,
  parseSteamFamilyPlaytimeByAppId,
  parseSteamLastPlayedTimes,
  parseSteamSharedLibraryApps,
  playtimeMapFromSharedApps,
  type SteamFamilyPlaytime,
  type SteamFamilySharedApp,
} from "./steam-family-library";
import {
  buildLegacySteamSnapshotFallback,
  buildSteamSnapshot,
  chunkSteamSnapshot,
  uploadSteamSnapshotChunks,
} from "./steam-sync-snapshot";
import { linkImportedSteamGameExecutables } from "./link-imported-steam-executables";
import {
  localGamesToSourceLibrary,
  readLocalSteamSource,
} from "./steam-local-source";
import { mergeLocalSteamLibraryWithStored } from "./steam-library-union";
import { getSteamLocation } from "../steam";
import { watchSteamLibraries } from "./steam-install-watcher";
import { AchievementWatcherManager } from "../achievements/achievement-watcher-manager";

const INTEGRATION_ENDPOINT = "/profile/integrations/steam";
const ACHIEVEMENT_FETCH_CONCURRENCY = 8;

const idleState = (): SteamSyncState => ({ status: "idle" });

const getHydraApiErrorMessage = (error: unknown): string | null => {
  if (typeof error === "object" && error !== null) {
    const response = (error as { response?: { data?: { message?: unknown } } })
      .response;
    const responseMessage = response?.data?.message;

    if (typeof responseMessage === "string") {
      return responseMessage;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return null;
};

const steamWebApiErrorBody = (error: unknown): string | null => {
  let body: unknown = null;

  if (error instanceof SteamWebApiHttpError) {
    body = error.body;
  } else if (typeof error === "object" && error !== null && "body" in error) {
    body = (error as { body: unknown }).body;
  }

  if (body == null) return null;

  return typeof body === "string" ? body : JSON.stringify(body);
};

const formatAchievementHttpDetail = (error: unknown, status: number | null) => {
  const message = getHydraApiErrorMessage(error);
  const body = steamWebApiErrorBody(error);
  const extras = [message, body].filter(Boolean);

  if (extras.length === 0) {
    return `HTTP ${status}`;
  }

  return `HTTP ${status}, ${extras.join(", ")}`;
};

const steamUnlocksToLocal = (
  achievements: SteamSourceAchievement[]
): UnlockedAchievement[] =>
  achievements.flatMap((achievement) => {
    if (!achievement.unlocked || !achievement.unlockTime) {
      return [];
    }

    return [
      {
        name: achievement.name,
        unlockTime: Date.parse(achievement.unlockTime),
      },
    ];
  });

const getSteamSyncFailureMessage = (error: unknown): string => {
  if (
    error instanceof SteamLocalLibraryError ||
    error instanceof SteamPrivateProfileError ||
    error instanceof SteamSyncRunNotPendingError ||
    error instanceof SteamSessionRequiredError ||
    error instanceof SteamAccountMismatchError
  ) {
    return error.message;
  }

  if (isSteamSourceRateLimited(error)) {
    return "profile/steam-rate-limited";
  }

  return getHydraApiErrorMessage(error) ?? "steam-sync-failed";
};

const throwIfAborted = (signal: AbortSignal) => {
  if (signal.aborted) {
    throw new SteamSyncAbortedError();
  }
};

const persistSyncRunId = async (syncRunId: string) => {
  await db.put(
    levelKeys.steamSyncRun,
    { syncRunId },
    { valueEncoding: "json" }
  );
};

const clearPersistedSyncRunId = async () => {
  try {
    await db.del(levelKeys.steamSyncRun);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "NotFoundError") {
      steamSyncLogger.error("Failed to clear persisted Steam sync run", error);
    }
  }
};

const fetchWithRetry = <T>(
  label: string,
  fn: () => Promise<T>,
  signal: AbortSignal
) =>
  withSteamSourceRetry(fn, {
    signal,
    onRetry: (status, delayMs, failedAttempt) => {
      steamSyncLogger.log(
        `${label} retry ${failedAttempt} after HTTP ${status}, waiting ${delayMs}ms`
      );
    },
  });

const mapPool = async <T, R>(
  items: T[],
  concurrency: number,
  signal: AbortSignal,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  const worker = async () => {
    for (;;) {
      throwIfAborted(signal);

      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;

      results[index] = await fn(items[index], index);
    }
  };

  const workerCount = Math.min(concurrency, items.length);
  if (workerCount === 0) return results;

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
};

class SteamSyncOrchestrator {
  private state: SteamSyncState = idleState();
  private abortController: AbortController | null = null;
  private runPromise: Promise<void> | null = null;
  private hasEmittedFinished = false;
  private origin: SteamSyncOrigin = "manual";

  getState() {
    return this.state;
  }

  clearReconnectRequired() {
    if (this.state.status === "idle" && this.state.requiresReconnect) {
      this.setState(idleState());
    }
  }

  async reconcilePersistedRun(latestSyncRunStatus?: SteamSyncRunStatus | null) {
    if (latestSyncRunStatus === "PENDING") {
      return;
    }

    await clearPersistedSyncRunId();
  }

  async start(origin: SteamSyncOrigin = "manual") {
    if (this.state.status === "running" || this.state.status === "cancelling") {
      steamSyncLogger.log(
        "Start ignored, sync already",
        this.state.status,
        this.state.syncRunId
      );
      return this.state;
    }

    this.hasEmittedFinished = false;
    this.origin = origin;
    this.abortController = new AbortController();
    this.setState({
      status: "running",
      syncRunId: "",
      phase: "starting",
      gamesFound: 0,
      gamesProcessed: 0,
    });

    const { signal } = this.abortController;
    this.runPromise = this.run(signal).finally(() => {
      this.runPromise = null;
      this.abortController = null;
    });

    return this.state;
  }

  async waitForCurrentRun() {
    for (;;) {
      const currentRun = this.runPromise;
      if (currentRun === null) return;
      await currentRun;
    }
  }

  private async fetchFamilyGame(
    token: SteamWebApiToken,
    steamAppId: string,
    signal: AbortSignal
  ) {
    const groupPayload = await fetchWithRetry(
      "family group",
      () => fetchSteamFamilyGroupForUser(token, signal),
      signal
    );
    const familyGroupId = parseSteamFamilyGroupId(groupPayload);
    if (!familyGroupId) {
      return {
        apps: [] as SteamFamilySharedApp[],
        playtimeSources: [] as Map<string, SteamFamilyPlaytime>[],
      };
    }

    const sharedPayload = await fetchWithRetry(
      `family game ${steamAppId}`,
      () => fetchSteamSharedLibraryApps(token, familyGroupId, signal),
      signal
    );
    const apps = parseSteamSharedLibraryApps(sharedPayload).filter(
      (game) => game.steamAppId === steamAppId
    );
    const playtimeSources = [playtimeMapFromSharedApps(apps)];

    try {
      const playtimePayload = await fetchWithRetry(
        `family playtime ${steamAppId}`,
        () => fetchSteamFamilyPlaytimeSummary(token, familyGroupId, signal),
        signal
      );
      playtimeSources.push(
        parseSteamFamilyPlaytimeByAppId(playtimePayload, token.steamId64)
      );
    } catch (error) {
      if (isSteamSyncAbortError(error)) throw error;
      steamSyncLogger.log("Steam family playtime unavailable", error);
    }

    return { apps, playtimeSources };
  }

  async collectGameSyncPayload(
    steamAppId: string,
    signal: AbortSignal
  ): Promise<SteamGameSyncPayload> {
    const account = await this.resolveSteamSyncAccount(signal);
    throwIfAborted(signal);
    const token = account.web;

    if (!token) {
      // No GNF session: Steam's own files still say whether the game is there
      // and how long it was played, which is what a single game's sync needs.
      return this.collectLocalGameSyncPayload(account, steamAppId);
    }

    try {
      return await this.collectWebGameSyncPayload(token, steamAppId, signal);
    } catch (error) {
      if (isSteamSyncAbortError(error)) throw error;

      // A cookie can outlive its session, and a private profile or a game Steam
      // no longer reports must not make the post-play sync fail while the same
      // numbers sit in Steam's own files. Mirrors the full-sync fallback.
      const refused =
        isSteamSourceLibraryFatal(error) ||
        error instanceof SteamPrivateProfileError ||
        error instanceof SteamSessionRequiredError ||
        (error instanceof Error &&
          error.message === `steam-game-not-found:${steamAppId}`);
      if (!refused) throw error;

      steamSyncLogger.log(
        `Steam refused the single-game request for ${steamAppId}; using Steam's local records`,
        error
      );
      return this.collectLocalGameSyncPayload(account, steamAppId);
    }
  }

  /** One game from GNF's own Steam session: owned list plus achievements. */
  private async collectWebGameSyncPayload(
    token: SteamWebApiToken,
    steamAppId: string,
    signal: AbortSignal
  ): Promise<SteamGameSyncPayload> {
    const ownedPayload = await fetchWithRetry(
      `game ${steamAppId}`,
      () => fetchSteamOwnedGame(token, steamAppId, signal),
      signal
    );
    const ownedGames = parseSteamSourceLibrary(ownedPayload).filter(
      (game) => game.steamAppId === steamAppId
    );
    const playtimeSources = [
      await this.fetchLastPlayedPlaytimeMap(token, signal),
    ];
    const family =
      ownedGames.length === 0
        ? await this.fetchFamilyGame(token, steamAppId, signal)
        : { apps: [], playtimeSources: [] };
    playtimeSources.push(...family.playtimeSources);

    const game = mergeSteamOwnedAndFamilyGames(
      ownedGames,
      family.apps,
      mergeSteamFamilyPlaytimeMaps(...playtimeSources)
    ).find((candidate) => candidate.steamAppId === steamAppId);

    if (!game) {
      throw new Error(`steam-game-not-found:${steamAppId}`);
    }

    let achievements:
      | SteamSnapshotPayload["games"][number]["achievements"]
      | undefined;
    try {
      const communitySession = await readSteamCommunitySession(signal);
      const communityLogin = communitySession.login;
      if (
        communityLogin.status === "logged-in" &&
        communityLogin.steamId64 !== token.steamId64
      ) {
        steamSyncLogger.log(
          `Skipping Steam achievements for ${steamAppId}: Community session belongs to another account`
        );
      } else if (communityLogin.status !== "logged-out") {
        const achievementsByAppId = await this.fetchAchievements(
          token,
          communitySession,
          [game],
          signal,
          false
        );
        achievements = buildSteamSnapshot([game], achievementsByAppId).games[0]
          ?.achievements;
      }
    } catch (error) {
      if (isSteamSyncAbortError(error)) throw error;
      steamSyncLogger.log(
        `Steam achievements unavailable for ${steamAppId}`,
        error
      );
    }

    return {
      playTimeInSeconds: game.playTimeInSeconds,
      lastPlayedAt: game.lastPlayedAt,
      ...(achievements ? { achievements } : {}),
    };
  }

  /** One game's playtime from Steam's local records. */
  private async collectLocalGameSyncPayload(
    account: Awaited<
      ReturnType<SteamSyncOrchestrator["resolveSteamSyncAccount"]>
    >,
    steamAppId: string
  ): Promise<SteamGameSyncPayload> {
    if (account.local.kind !== "signed-in") {
      throw new SteamLocalLibraryError(
        account.local.kind === "no-installation"
          ? "no-steam-installation"
          : "steam-signed-out"
      );
    }

    const local = account.local;
    if (!local.session.matchesLinked) throw new SteamAccountMismatchError();

    const game = local.games.find((entry) => entry.steamAppId === steamAppId);
    if (!game) throw new Error(`steam-game-not-found:${steamAppId}`);

    const playtime = local.playtime.get(steamAppId);
    return {
      playTimeInSeconds: (playtime?.minutes ?? 0) * 60,
      lastPlayedAt: playtime?.lastPlayedAt ?? null,
    };
  }

  async cancel() {
    if (this.state.status !== "running") {
      steamSyncLogger.log("Cancel ignored, sync is", this.state.status);
      return;
    }

    const syncRunId = this.state.syncRunId;
    steamSyncLogger.log("Cancel requested", syncRunId || "(no run id yet)");
    this.setState({ status: "cancelling", syncRunId });
    this.abortController?.abort();
    await this.runPromise?.catch(() => {});
  }

  private setState(state: SteamSyncState) {
    this.state = state;
    WindowManager.sendToAppWindows("on-steam-sync-progress", state);
  }

  private emitFinished(payload: SteamSyncFinishedPayload) {
    if (this.hasEmittedFinished) return;

    this.hasEmittedFinished = true;
    WindowManager.sendToAppWindows("on-steam-sync-finished", payload);
  }

  private async createOrResumeRun(signal: AbortSignal) {
    steamSyncLogger.log("POST", `${INTEGRATION_ENDPOINT}/sync`);

    try {
      const { syncRunId } = await HydraApi.post<{ syncRunId: string }>(
        `${INTEGRATION_ENDPOINT}/sync`,
        undefined,
        { signal }
      );

      steamSyncLogger.log("Created sync run", syncRunId);
      return syncRunId;
    } catch (error) {
      if (!isSteamSyncConflict(error)) {
        throw error;
      }

      steamSyncLogger.log("POST /sync returned 409, reading latestSyncRun");

      const status = await HydraApi.get<SteamIntegrationStatus>(
        INTEGRATION_ENDPOINT,
        undefined,
        { signal }
      );

      if (
        status.connected &&
        status.latestSyncRun?.status === "PENDING" &&
        status.latestSyncRun.id
      ) {
        steamSyncLogger.log("Resuming PENDING run", status.latestSyncRun.id);
        return status.latestSyncRun.id;
      }

      if (status.connected && status.latestSyncRun?.status === "RUNNING") {
        steamSyncLogger.log(
          "Another Steam sync is RUNNING",
          status.latestSyncRun.id
        );
        throw new SteamSyncInProgressError();
      }

      steamSyncLogger.error("409 without a resumable PENDING run", status);
      throw error;
    }
  }

  private async cancelPendingRun(syncRunId: string) {
    if (!syncRunId) return;

    steamSyncLogger.log("DELETE pending run", syncRunId);

    try {
      await HydraApi.delete(`${INTEGRATION_ENDPOINT}/sync/${syncRunId}`);
      steamSyncLogger.log("Pending run cancelled", syncRunId);
    } catch (error) {
      steamSyncLogger.error("Failed to cancel pending run", syncRunId, error);
    }
  }

  /**
   * Who and what to sync.
   *
   * `web` is GNF's own Steam session (captured when Steam is linked in GNF);
   * it gives the full owned library and achievement pages. `local` is Steam's
   * own state on this PC, which exists for anyone signed in to the Steam app.
   * The local account is the source of truth when present: a person signed
   * into Steam should never be told to sign in again because GNF has no web
   * session of its own. Loading the store page above is what produced that
   * endless "sign in again"; it is now optional.
   */
  private async resolveSteamSyncAccount(
    signal: AbortSignal,
    knownStatus?: SteamIntegrationStatus
  ) {
    const status =
      knownStatus ??
      (await HydraApi.get<SteamIntegrationStatus>(
        INTEGRATION_ENDPOINT,
        undefined,
        { signal }
      ));

    // The linked account is what the server keeps a snapshot for; the local
    // Steam client provides the session and library that used to be missing.
    if (!status.connected) {
      throw new SteamSessionRequiredError();
    }
    const linkedSteamId64 = status.steamId64;

    const steamDir = await getSteamLocation().catch(() => null);
    const local = await readLocalSteamSource({
      steamDir,
      linkedSteamId64,
    });

    let web: SteamWebApiToken | null = null;
    if (status.connected && (await hasSteamStoreSessionCookie())) {
      try {
        web = await getSteamWebApiToken(signal);
        if (web.steamId64 !== status.steamId64) {
          steamSyncLogger.log(
            "GNF's Steam store session belongs to another account; ignoring it"
          );
          web = null;
        }
      } catch (error) {
        if (isSteamSyncAbortError(error)) throw error;
        steamSyncLogger.log(
          "No GNF Steam store session; using Steam's local sign-in"
        );
        web = null;
      }
    }

    const localSteamId64 =
      local.kind === "signed-in" ? local.session.steamId64 : null;

    // A linked account with no GNF session falls back to Steam's local account,
    // which must be the linked one: syncing another person's library into this
    // account would be worse than an actionable error. When GNF's own session
    // is available it already belongs to the linked account, so Steam being
    // signed in as somebody else only means achievements are skipped.
    if (!web && local.kind === "signed-in" && !local.session.matchesLinked) {
      throw new SteamAccountMismatchError();
    }

    return {
      status,
      resolvedSteamId64: web?.steamId64 ?? localSteamId64 ?? linkedSteamId64,
      local,
      web,
    };
  }

  /**
   * Reads the owned library from the best available source.
   *
   * Order: GNF's web session (full account library, including family sharing),
   * then Steam's own local state (installed and updating apps, with playtime
   * from `localconfig.vdf`). A web answer that fails keeps its own message
   * unless Steam simply will not show the library, in which case the local
   * read is the honest fallback.
   */
  private async readLibraryFrom(
    account: Awaited<
      ReturnType<SteamSyncOrchestrator["resolveSteamSyncAccount"]>
    >,
    signal: AbortSignal
  ): Promise<{ games: SteamSourceLibraryGame[]; source: "web" | "local" }> {
    let refusal: unknown = null;

    if (account.web) {
      try {
        const games = await this.fetchLibrary(account.web, signal);
        // An empty answer is not a library GNF may publish: the merge after a
        // sync hides Steam imports missing from the snapshot. A live account
        // with no games is indistinguishable from a filtered response, so it
        // falls back to Steam's local state like a private profile does.
        if (games.length === 0) {
          throw new SteamLocalLibraryError("steam-library-empty");
        }
        return { games, source: "web" };
      } catch (error) {
        throwIfAborted(signal);
        // A cookie can outlive the session it represents. A rejected web
        // session (401/403) is exactly as actionable as a private profile:
        // Steam's local sign-in still has the library, so use it rather than
        // ending the sync with "log in again".
        if (
          !(
            isSteamSourceLibraryFatal(error) ||
            error instanceof SteamPrivateProfileError ||
            error instanceof SteamSessionRequiredError ||
            error instanceof SteamLocalLibraryError
          )
        ) {
          throw error;
        }
        refusal = error;
        steamSyncLogger.log(
          "Steam refused the owned-games request; reading Steam's local library"
        );
      }
    }

    try {
      return { games: await this.readLocalLibrary(account), source: "local" };
    } catch (error) {
      // "Steam is not installed here" explains why no fallback exists, but it
      // hides the real reason the library was refused. Keep the private
      // profile answer the user can act on.
      if (
        refusal &&
        error instanceof SteamLocalLibraryError &&
        error.failure === "no-steam-installation"
      ) {
        throw refusal;
      }
      throw error;
    }
  }

  /**
   * The library from Steam's own files. A signed-out Steam, a Steam install
   * with no account, or a library with nothing in it each get their own
   * failure so the card can say which one happened.
   */
  private async readLocalLibrary(
    account: Awaited<
      ReturnType<SteamSyncOrchestrator["resolveSteamSyncAccount"]>
    >
  ): Promise<SteamSourceLibraryGame[]> {
    if (account.local.kind === "no-installation") {
      steamSyncLogger.error("No Steam installation found on this PC");
      throw new SteamLocalLibraryError("no-steam-installation");
    }
    if (account.local.kind === "signed-out") {
      steamSyncLogger.error("Steam is installed but nobody is signed in");
      throw new SteamLocalLibraryError("steam-signed-out");
    }

    const local = account.local;
    if (!local.session.matchesLinked) {
      throw new SteamAccountMismatchError();
    }

    const games = localGamesToSourceLibrary({
      games: local.games,
      playtime: local.playtime,
    }).filter((game) => !isSkippedSteamLibraryTitle(game.name));

    steamSyncLogger.log("Steam local library", {
      steamId64: local.session.steamId64,
      games: games.length,
      playtimeAccounts: local.playtimeAvailable,
    });

    if (games.length === 0) {
      throw new SteamLocalLibraryError("steam-library-empty");
    }

    return games;
  }

  private async fetchLibrary(token: SteamWebApiToken, signal: AbortSignal) {
    steamSyncLogger.log("GET Steam GetOwnedGames");

    try {
      const response = await fetchWithRetry(
        "library",
        () => fetchSteamOwnedGames(token, signal),
        signal
      );

      if (response != null && typeof response !== "object") {
        steamSyncLogger.log(
          "Unexpected Steam library payload",
          typeof response
        );
      }

      if (isSteamPrivateProfilePayload(response)) {
        throw new SteamPrivateProfileError();
      }

      const ownedGames = parseSteamSourceLibrary(response);
      const mergedGames = await this.mergeFamilyLibrary(
        ownedGames,
        token,
        signal
      );
      const games = mergedGames.filter(
        (game) => !isSkippedSteamLibraryTitle(game.name)
      );
      steamSyncLogger.log(
        "Library games found",
        games.length,
        "skipped titles",
        mergedGames.length - games.length
      );
      return games;
    } catch (error) {
      if (
        error instanceof SteamWebApiHttpError &&
        (error.status === 401 || error.status === 403)
      ) {
        throw new SteamSessionRequiredError();
      }

      if (isSteamSourceLibraryFatal(error)) {
        steamSyncLogger.error(
          "Steam answered the owned-games request as a private profile"
        );
        throw new SteamPrivateProfileError();
      }

      throw error;
    }
  }

  private async fetchLastPlayedPlaytimeMap(
    token: SteamWebApiToken,
    signal: AbortSignal
  ) {
    try {
      steamSyncLogger.log("GET Steam ClientGetLastPlayedTimes");
      const lastPlayedPayload = await fetchWithRetry(
        "last played times",
        () => fetchSteamLastPlayedTimes(token, signal),
        signal
      );
      return parseSteamLastPlayedTimes(lastPlayedPayload);
    } catch (error) {
      if (isSteamSyncAbortError(error)) {
        throw error;
      }

      steamSyncLogger.log("Steam last played times unavailable", error);
      return new Map<string, SteamFamilyPlaytime>();
    }
  }

  private async mergeFamilyLibrary(
    ownedGames: SteamSourceLibraryGame[],
    token: SteamWebApiToken,
    signal: AbortSignal
  ) {
    const playtimeSources = [
      await this.fetchLastPlayedPlaytimeMap(token, signal),
    ];
    let familyApps: SteamFamilySharedApp[] = [];

    try {
      steamSyncLogger.log("GET Steam GetFamilyGroupForUser");
      const groupPayload = await fetchWithRetry(
        "family group",
        () => fetchSteamFamilyGroupForUser(token, signal),
        signal
      );
      const familyGroupId = parseSteamFamilyGroupId(groupPayload);
      if (!familyGroupId) {
        steamSyncLogger.log("Steam family group not found");
      } else {
        steamSyncLogger.log("GET Steam GetSharedLibraryApps");
        const sharedPayload = await fetchWithRetry(
          "family library",
          () => fetchSteamSharedLibraryApps(token, familyGroupId, signal),
          signal
        );
        familyApps = parseSteamSharedLibraryApps(sharedPayload);
        playtimeSources.push(playtimeMapFromSharedApps(familyApps));

        try {
          steamSyncLogger.log("GET Steam GetPlaytimeSummary");
          const playtimePayload = await fetchWithRetry(
            "family playtime",
            () => fetchSteamFamilyPlaytimeSummary(token, familyGroupId, signal),
            signal
          );
          playtimeSources.push(
            parseSteamFamilyPlaytimeByAppId(playtimePayload, token.steamId64)
          );
        } catch (error) {
          if (isSteamSyncAbortError(error)) {
            throw error;
          }

          steamSyncLogger.log("Steam family playtime unavailable", error);
        }
      }
    } catch (error) {
      if (isSteamSyncAbortError(error)) {
        throw error;
      }

      steamSyncLogger.log("Steam family library unavailable", error);
    }

    const playtimeByAppId = mergeSteamFamilyPlaytimeMaps(...playtimeSources);
    const games = mergeSteamOwnedAndFamilyGames(
      ownedGames,
      familyApps,
      playtimeByAppId
    );
    steamSyncLogger.log(
      "Family library games found",
      familyApps.length,
      "merged total",
      games.length,
      "with playtime",
      countSteamFamilyPlaytimeEntries(playtimeByAppId)
    );
    return games;
  }

  private async persistLocalAchievementCounts(
    steamAppId: string,
    schemaCount: number,
    unlockedCount: number
  ) {
    const gameKey = levelKeys.game("steam", steamAppId);
    await updateGameRecord(gameKey, (localGame) =>
      mergePersistedAchievementTotals("steam", steamAppId, localGame, {
        achievementCount: schemaCount,
        unlockedAchievementCount: unlockedCount,
      })
    );
  }

  private async fetchAchievements(
    token: SteamWebApiToken,
    communitySession: SteamCommunitySession,
    games: SteamSourceLibraryGame[],
    signal: AbortSignal,
    trackProgress = true
  ) {
    const achievementsByAppId = new Map<
      string,
      SteamSourceAchievement[] | undefined
    >();
    let gamesProcessed = 0;
    let rateLimited = false;
    let sessionExpired = false;
    let runGone = false;

    await mapPool(
      games,
      ACHIEVEMENT_FETCH_CONCURRENCY,
      signal,
      async (game, index) => {
        throwIfAborted(signal);

        try {
          if (rateLimited || sessionExpired || runGone) {
            steamSyncLogger.log(
              `Skipping achievements for ${game.steamAppId} ${game.name} (${runGone ? "HTTP 409" : rateLimited ? "HTTP 429" : "login page"})`
            );
            achievementsByAppId.set(game.steamAppId, undefined);
            return;
          }

          const scrapeCommunity = shouldFetchSteamCommunityAchievements(
            game.playTimeInSeconds
          );

          steamSyncLogger.log(
            `GET Steam achievements ${index + 1}/${games.length}`,
            game.steamAppId,
            game.name,
            scrapeCommunity ? "community" : "schema only"
          );

          let schemaPayload: unknown;
          const loadSchema = async (steamAppId: string) => {
            schemaPayload = await fetchSteamGameAchievementSchema(
              token,
              steamAppId,
              signal
            );
            return schemaPayload;
          };

          const response = scrapeCommunity
            ? await fetchWithRetry(
                `achievements ${game.steamAppId}`,
                () =>
                  fetchSteamCommunityPlayerAchievements({
                    steamId64: token.steamId64,
                    steamAppId: game.steamAppId,
                    signal,
                    communityFetch: communitySession.fetch,
                    timeZoneOffsetSeconds:
                      communitySession.timeZoneOffsetSeconds,
                    loadSchema,
                  }),
                signal
              )
            : { achievements: [] };

          if (schemaPayload == null) {
            try {
              schemaPayload = await loadSchema(game.steamAppId);
            } catch (schemaError) {
              steamSyncLogger.log(
                `Schema unavailable for ${game.steamAppId} ${game.name}`,
                schemaError
              );
            }
          }

          if (response != null && typeof response !== "object") {
            steamSyncLogger.log(
              "Unexpected Steam achievements payload",
              game.steamAppId,
              typeof response
            );
          }

          const achievements = parseSteamSourceAchievements(response);
          const catalogue =
            schemaPayload != null
              ? catalogueFromSteamSchema(game.steamAppId, schemaPayload)
              : [];
          const schemaCount =
            catalogue.length > 0 ? catalogue.length : achievements.length;

          const current = AchievementMemoryStore.get("steam", game.steamAppId);
          const unlockedAchievements = mergeUnlockedAchievementLists(
            steamUnlocksToLocal(achievements),
            current?.unlockedAchievements ?? []
          );

          steamSyncLogger.log(
            `Achievements for ${game.steamAppId} ${game.name}: ${unlockedAchievements.length} unlocked / ${schemaCount}`
          );

          AchievementMemoryStore.set(
            "steam",
            game.steamAppId,
            withSteamAchievementCatalogue(
              current,
              catalogue,
              unlockedAchievements
            )
          );
          UnlockedAchievementsCache.invalidate("steam", game.steamAppId);

          await this.persistLocalAchievementCounts(
            game.steamAppId,
            schemaCount,
            unlockedAchievements.length
          );

          achievementsByAppId.set(game.steamAppId, achievements);
        } catch (error) {
          if (isSteamSyncAbortError(error)) throw error;

          // The account session is validated before this loop; one game's page must not fail the run.
          const status = getSteamSourceHttpStatus(error);
          const detail = formatAchievementHttpDetail(error, status);

          if (
            error instanceof Error &&
            error.name === "SteamSessionRequiredError"
          ) {
            sessionExpired = true;
            steamSyncLogger.log(
              `Skipping achievements for ${game.steamAppId} ${game.name} (login page)`
            );
            achievementsByAppId.set(game.steamAppId, undefined);
            return;
          }

          if (status === 401) {
            sessionExpired = true;
            steamSyncLogger.log(
              `Steam Community rejected the session; achievements skipped for the rest of this sync (${detail})`
            );
            achievementsByAppId.set(game.steamAppId, undefined);
            return;
          }

          if (status === 409) {
            runGone = true;
            achievementsByAppId.set(game.steamAppId, undefined);
            return;
          }

          if (isSteamRateLimitStatus(status)) {
            rateLimited = true;
          }

          // Achievements are decoration: a rate limit, a changed page or a
          // single bad payload must never discard a library that already
          // downloaded. Omitting a game's field leaves the stored unlocks
          // alone; the next sync fills them in.
          steamSyncLogger.log(
            `Skipping achievements for ${game.steamAppId} ${game.name} (${detail})`
          );
          achievementsByAppId.set(game.steamAppId, undefined);
          if (!isSteamSourceAchievementSkippable(error)) {
            steamSyncLogger.error(
              `Unexpected achievements error for ${game.steamAppId} ${game.name}`,
              error
            );
          }
        } finally {
          gamesProcessed += 1;

          if (trackProgress && this.state.status === "running") {
            this.setState({
              ...this.state,
              phase: "achievements",
              gamesFound: games.length,
              gamesProcessed,
            });
          }
        }
      }
    );

    if (runGone) {
      throw new SteamSyncRunNotPendingError();
    }

    if (rateLimited) {
      steamSyncLogger.log(
        "Steam rate limited achievement pages; publishing the library without the rest"
      );
    }

    return achievementsByAppId;
  }

  private async publishSnapshot(
    syncRunId: string,
    snapshot: SteamSnapshotPayload,
    signal: AbortSignal
  ) {
    throwIfAborted(signal);

    const chunks = chunkSteamSnapshot(snapshot);
    const setPublishProgress = (uploadedChunks: number) =>
      this.setState({
        status: "running",
        syncRunId,
        phase: "publishing",
        gamesFound: chunks.length + 1,
        gamesProcessed: uploadedChunks,
      });

    setPublishProgress(0);
    const unlockedCount = snapshot.games.reduce(
      (total, game) => total + (game.achievements?.length ?? 0),
      0
    );

    steamSyncLogger.log(
      "PUT snapshot chunks",
      chunks.length,
      "chunks,",
      snapshot.games.length,
      "games,",
      unlockedCount,
      "unlocked achievements"
    );

    try {
      await uploadSteamSnapshotChunks(
        chunks,
        async (chunk, chunkIndex) => {
          throwIfAborted(signal);
          await HydraApi.put(
            `${INTEGRATION_ENDPOINT}/sync/${syncRunId}/snapshot/chunks/${chunkIndex}`,
            chunk,
            { signal }
          );
          setPublishProgress(chunkIndex + 1);
        },
        async () => {
          throwIfAborted(signal);
          await HydraApi.post(
            `${INTEGRATION_ENDPOINT}/sync/${syncRunId}/snapshot/commit`,
            undefined,
            { signal }
          );
          setPublishProgress(chunks.length + 1);
        }
      );
    } catch (error) {
      if (getSteamSourceHttpStatus(error) !== 404) throw error;

      const legacyFallback = buildLegacySteamSnapshotFallback(snapshot);

      steamSyncLogger.log(
        "Chunked snapshot endpoint unavailable; using legacy snapshot endpoint",
        { deferredAchievementGames: legacyFallback.gameUploads.length }
      );
      throwIfAborted(signal);
      await HydraApi.put(
        `${INTEGRATION_ENDPOINT}/sync/${syncRunId}/snapshot`,
        legacyFallback.snapshot,
        { signal }
      );

      for (const gameUpload of legacyFallback.gameUploads) {
        for (const chunk of gameUpload.chunks) {
          throwIfAborted(signal);
          await HydraApi.put(
            `${INTEGRATION_ENDPOINT}/games/${encodeURIComponent(gameUpload.steamAppId)}`,
            chunk,
            { signal }
          );
        }
      }
    }

    steamSyncLogger.log("Snapshot published");
  }

  private async run(signal: AbortSignal) {
    let syncRunId = "";
    let snapshotPublished = false;

    steamSyncLogger.log("Steam sync started");

    try {
      // Check the linked account before asking the server for a run: an
      // unlinked Steam used to fail deep inside the sync endpoint with a
      // message nobody could act on.
      const linkedStatus = await HydraApi.get<SteamIntegrationStatus>(
        INTEGRATION_ENDPOINT,
        undefined,
        { signal }
      );
      if (!linkedStatus.connected) throw new SteamSessionRequiredError();
      throwIfAborted(signal);

      syncRunId = await this.createOrResumeRun(signal);
      throwIfAborted(signal);

      await persistSyncRunId(syncRunId);
      this.setState({
        status: "running",
        syncRunId,
        phase: "library",
        gamesFound: 0,
        gamesProcessed: 0,
      });

      const account = await this.resolveSteamSyncAccount(signal, linkedStatus);
      throwIfAborted(signal);

      // The Community page gives achievement pages. It is not what decides
      // whether a sync may run: Steam's local sign-in has already answered
      // that. A signed-out or different Community session only means
      // achievements are skipped below.
      // Achievements are the only thing that needs Steam's Community pages, so
      // a sync without GNF's own session never opens that hidden window.
      let communitySession: SteamCommunitySession | null = null;
      if (account.web) {
        try {
          communitySession = await readSteamCommunitySession(signal);
          const communityLogin = communitySession.login;
          if (
            communityLogin.status === "logged-in" &&
            account.resolvedSteamId64 &&
            communityLogin.steamId64 !== account.resolvedSteamId64
          ) {
            steamSyncLogger.log(
              "Steam Community session belongs to another account; achievements skipped"
            );
            communitySession = null;
          }
        } catch (error) {
          if (isSteamSyncAbortError(error)) throw error;
          steamSyncLogger.log("Steam Community session unavailable", error);
          communitySession = null;
        }
      }

      const library = await this.readLibraryFrom(account, signal);
      throwIfAborted(signal);
      // A local read only knows the manifests on this PC. Sending it alone
      // would describe uninstalled imports as removed, so GNF's stored Steam
      // imports are added back before publishing.
      const games =
        library.source === "local"
          ? mergeLocalSteamLibraryWithStored(
              library.games,
              (await gamesSublevel.iterator().all()).map(([, game]) => game)
            )
          : library.games;

      this.setState({
        status: "running",
        syncRunId,
        phase: "achievements",
        gamesFound: games.length,
        gamesProcessed: 0,
      });

      const achievementsByAppId =
        library.source === "web" && account.web && communitySession
          ? await this.fetchAchievements(
              account.web,
              communitySession,
              games,
              signal
            )
          : new Map<string, SteamSourceAchievement[] | undefined>();
      throwIfAborted(signal);

      const snapshot = buildSteamSnapshot(games, achievementsByAppId);

      await this.publishSnapshot(syncRunId, snapshot, signal);
      snapshotPublished = true;

      steamSyncLogger.log("Merging remote games into local library");
      this.setState({
        status: "running",
        syncRunId,
        phase: "merging",
        gamesFound: 0,
        gamesProcessed: 0,
      });
      const linkedExecutableCount = await AchievementWatcherManager.runBatch(
        async () => {
          await mergeWithRemoteGames((processed, total) => {
            if (signal.aborted) return;

            this.setState({
              status: "running",
              syncRunId,
              phase: "merging",
              gamesFound: total,
              gamesProcessed: processed,
            });
          });
          steamSyncLogger.log("Remote games merged");
          WindowManager.sendToAppWindows("on-library-batch-complete");

          this.setState({
            status: "running",
            syncRunId,
            phase: "executables",
            gamesFound: 0,
            gamesProcessed: 0,
          });

          return linkImportedSteamGameExecutables((processed, total) => {
            if (signal.aborted) return;

            this.setState({
              status: "running",
              syncRunId,
              phase: "executables",
              gamesFound: total,
              gamesProcessed: processed,
            });
          });
        }
      );
      steamSyncLogger.log("Library merge finished", {
        linkedExecutableCount,
      });
      void watchSteamLibraries();
      WindowManager.sendToAppWindows("on-library-batch-complete");

      this.setState({
        status: "running",
        syncRunId,
        phase: "finishing",
        gamesFound: 0,
        gamesProcessed: 0,
      });

      const status =
        await HydraApi.get<SteamIntegrationStatus>(INTEGRATION_ENDPOINT);

      steamSyncLogger.log("Steam sync succeeded", {
        lastSyncedAt:
          status.connected || status.snapshotPreserved
            ? status.lastSyncedAt
            : null,
        latestSyncRun:
          status.connected || status.snapshotPreserved
            ? status.latestSyncRun
            : null,
      });

      await clearPersistedSyncRunId();
      this.setState(idleState());
      this.emitFinished({
        ok: true,
        status,
        origin: this.origin,
        librarySource: library.source,
        // For a local read this is the number of games Steam has installed,
        // not the larger union published alongside them.
        gamesImported: library.games.length,
      });
    } catch (error) {
      const aborted = isSteamSyncAbortError(error);

      if (aborted) {
        steamSyncLogger.log("Steam sync aborted", syncRunId || "(no run id)");
        if (!snapshotPublished) {
          await this.cancelPendingRun(syncRunId);
        }
        await clearPersistedSyncRunId();
        this.setState(idleState());
        this.emitFinished({
          ok: false,
          message: "steam-sync-aborted",
          origin: this.origin,
        });
        return;
      }

      if (error instanceof SteamSyncInProgressError) {
        steamSyncLogger.error("Steam sync already running on the server");
        this.setState(idleState());
        this.emitFinished({
          ok: false,
          message: error.message,
          origin: this.origin,
        });
        return;
      }

      const message = getSteamSyncFailureMessage(error);

      steamSyncLogger.error("Steam sync failed", message);
      this.setState(
        isSteamReconnectRequired(message)
          ? { status: "idle", requiresReconnect: true }
          : idleState()
      );
      this.emitFinished({ ok: false, message, origin: this.origin });
      if (
        !snapshotPublished &&
        !(error instanceof SteamSyncRunNotPendingError)
      ) {
        await this.cancelPendingRun(syncRunId);
      }
      await clearPersistedSyncRunId();
    }
  }
}

export const steamSyncOrchestrator = new SteamSyncOrchestrator();
