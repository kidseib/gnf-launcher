import type {
  SteamGameSyncPayload,
  SteamIntegrationStatus,
  SteamSourceAchievement,
  SteamSourceLibraryGame,
} from "@types";

import {
  SteamAccountMismatchError,
  SteamLocalLibraryError,
  SteamPrivateProfileError,
  SteamSessionRequiredError,
  isSteamSyncAbortError,
} from "./steam-sync-errors.js";
import {
  getSteamSourceHttpStatus,
  isSteamSourceLibraryFatal,
} from "./steam-source-retry.js";
import type { LocalSteamOutcome } from "./steam-local-source.js";
import type { SteamStoreSession } from "./steam-web-api.js";

/**
 * Opens GNF's own Steam Store session for as long as `run` needs it.
 *
 * Upstream Hydra reads Steam's protobuf endpoints from inside a hidden Store
 * page, so the session only exists while that page is open: the request
 * function is bound to its window. Everything that needs Steam's web answers
 * has to run inside one call, not after it.
 */
export type SteamStoreSessionRunner = <T>(
  run: (session: SteamStoreSession) => Promise<T>
) => Promise<T>;

export type SteamSyncSources = {
  /** The account GNF linked; every source below must belong to it. */
  linkedSteamId64: string;
  /** Steam's own sign-in and files on this PC. */
  local: LocalSteamOutcome;
  /**
   * GNF's own Store session, or null when GNF holds no store sign-in at all
   * (nobody signed in inside GNF, so opening the page would only cost a window
   * and an endless "sign in again").
   */
  store: SteamStoreSessionRunner | null;
};

export type SteamSyncLog = (message: string, ...details: unknown[]) => void;

/**
 * Whether an error means "this source cannot answer" instead of "the sync
 * failed".
 *
 * These are the cases where Steam's own files on this PC are the honest
 * answer: no session, an expired one, a session that belongs to another
 * account, a private profile, an empty library, or Steam refusing the request
 * outright. A rate limit, a transport failure or a malformed payload is not in
 * this set: falling back there would publish this PC's installed subset over a
 * library that already synced.
 */
export const isSteamSourceUnavailable = (error: unknown): boolean =>
  error instanceof SteamSessionRequiredError ||
  error instanceof SteamPrivateProfileError ||
  error instanceof SteamAccountMismatchError ||
  (error instanceof SteamLocalLibraryError &&
    error.failure === "steam-library-empty") ||
  isSteamSourceLibraryFatal(error) ||
  getSteamSourceHttpStatus(error) === 401;

/**
 * Who and what to sync.
 *
 * The linked account decides the sync; the local Steam client and GNF's own
 * Store session are the two ways to read it. A person signed into Steam should
 * never be told to sign in again because GNF has no web session of its own, so
 * the local read is always available and the Store session is optional.
 */
export const resolveSteamSyncSources = async ({
  status,
  readLocal,
  hasStoreSession,
  withStoreSession,
  log,
}: {
  status: SteamIntegrationStatus;
  readLocal: () => Promise<LocalSteamOutcome>;
  hasStoreSession: () => Promise<boolean>;
  withStoreSession: SteamStoreSessionRunner;
  log: SteamSyncLog;
}): Promise<SteamSyncSources> => {
  // The linked account is what the server keeps a snapshot for; without it
  // there is nothing to sync into.
  if (!status.connected) {
    throw new SteamSessionRequiredError();
  }

  const linkedSteamId64 = status.steamId64;
  const local = await readLocal();

  const openStore: SteamStoreSessionRunner = async (run) =>
    withStoreSession(async (session) => {
      // Syncing another person's library into this account would be worse than
      // using Steam's own files, so a mismatched session is simply unusable.
      if (session.steamId64 !== linkedSteamId64) {
        log(
          "GNF's Steam store session belongs to another account; ignoring it"
        );
        throw new SteamAccountMismatchError();
      }

      return run(session);
    });

  const store = (await hasStoreSession()) ? openStore : null;

  // Without a Store session Steam's local account must be the linked one. When
  // a Store session does exist, a mismatch discovered while opening it falls
  // back to the local read, which applies this same check.
  if (!store && local.kind === "signed-in" && !local.session.matchesLinked) {
    throw new SteamAccountMismatchError();
  }

  return { linkedSteamId64, local, store };
};

type StoreAttempt<T> = { ok: true; value: T } | { ok: false; refusal: unknown };

/**
 * Runs `run` inside one Store session and classifies the outcome.
 *
 * Failing to open the session only means it is unusable. An error from inside
 * it is a refusal only when `unavailable` says so; a rate limit, a broken
 * payload or a cancelled sync must not be answered from this PC's files.
 */
const openStoreSession = async <T>(
  store: SteamStoreSessionRunner,
  run: (session: SteamStoreSession) => Promise<T>,
  unavailable: (error: unknown) => boolean,
  onUnavailable: () => void
): Promise<StoreAttempt<T>> => {
  let ran = false;

  try {
    return {
      ok: true,
      value: await store(async (session) => {
        ran = true;
        return run(session);
      }),
    };
  } catch (error) {
    if (isSteamSyncAbortError(error)) throw error;
    if (ran && !unavailable(error)) throw error;

    onUnavailable();
    return { ok: false, refusal: ran ? error : null };
  }
};

export type SteamStoreSnapshot = {
  games: SteamSourceLibraryGame[];
  /** Per-game achievements, or null when Steam's Community pages were skipped. */
  achievements: Map<string, SteamSourceAchievement[] | undefined> | null;
};

export type SteamSnapshotSource = SteamStoreSnapshot & {
  /** "web" is the account's full library; "local" is this PC's manifests. */
  source: "web" | "local";
  /** Games the source itself read, before stored imports are added back. */
  importedGames: number;
};

/**
 * The library to publish, from GNF's own session or from Steam's files.
 *
 * A Store session that cannot answer degrades to Steam's local state; only the
 * refusals listed in `isSteamSourceUnavailable` do. When neither source has a
 * library the local failure is reported, except that "no Steam installation"
 * is replaced by the refusal: it explains why the fallback was needed.
 */
export const collectSteamSnapshotSource = async ({
  sources,
  signal,
  readStore,
  readLocal,
  log,
}: {
  sources: SteamSyncSources;
  signal: AbortSignal;
  readStore: (session: SteamStoreSession) => Promise<SteamStoreSnapshot>;
  readLocal: () => Promise<{
    games: SteamSourceLibraryGame[];
    importedGames: number;
  }>;
  log: SteamSyncLog;
}): Promise<SteamSnapshotSource> => {
  signal.throwIfAborted();

  let refusal: unknown = null;

  if (sources.store) {
    const attempt = await openStoreSession(
      sources.store,
      async (session) => {
        const result = await readStore(session);

        // An empty answer is not a library GNF may publish: the merge after a
        // sync hides Steam imports missing from the snapshot. A live account
        // with no games is indistinguishable from a filtered response, so it
        // falls back to Steam's local state like a private profile does.
        if (result.games.length === 0) {
          throw new SteamLocalLibraryError("steam-library-empty");
        }

        return result;
      },
      isSteamSourceUnavailable,
      () =>
        log(
          "Steam's own session could not answer; reading Steam's local library"
        )
    );

    if (attempt.ok) {
      return {
        games: attempt.value.games,
        achievements: attempt.value.achievements,
        source: "web",
        importedGames: attempt.value.games.length,
      };
    }

    refusal = attempt.refusal;
  }

  try {
    signal.throwIfAborted();
    const local = await readLocal();
    return {
      games: local.games,
      achievements: null,
      source: "local",
      importedGames: local.importedGames,
    };
  } catch (error) {
    // The fallback failed too, and its own message can hide the reason the
    // library was refused: "not installed" and "nothing local matched" both
    // describe this PC, while a private profile describes the account the user
    // can actually fix. Keep the refusal in those two cases; `steam-signed-out`
    // stays, because that one is about this PC as well.
    if (
      refusal &&
      error instanceof SteamLocalLibraryError &&
      (error.failure === "no-steam-installation" ||
        error.failure === "steam-library-empty")
    ) {
      throw refusal;
    }

    throw error;
  }
};

/**
 * One game from GNF's own session, or Steam's local records.
 *
 * A cookie can outlive its session, and a private profile or a game Steam no
 * longer reports must not make the post-play sync fail while the same numbers
 * sit in Steam's own files. Any other failure stays a failure, because the
 * local record would silently be the wrong answer.
 */
export const collectSteamGamePayload = async ({
  sources,
  steamAppId,
  signal,
  readStore,
  readLocal,
  log,
}: {
  sources: SteamSyncSources;
  steamAppId: string;
  signal: AbortSignal;
  readStore: (session: SteamStoreSession) => Promise<SteamGameSyncPayload>;
  readLocal: () => Promise<SteamGameSyncPayload>;
  log: SteamSyncLog;
}): Promise<SteamGameSyncPayload> => {
  const notFound = `steam-game-not-found:${steamAppId}`;

  signal.throwIfAborted();

  if (sources.store) {
    const attempt = await openStoreSession(
      sources.store,
      readStore,
      (error) =>
        isSteamSourceUnavailable(error) ||
        (error instanceof Error && error.message === notFound),
      () =>
        log(
          `Steam refused the single-game request for ${steamAppId}; using Steam's local records`
        )
    );

    if (attempt.ok) return attempt.value;
  }

  signal.throwIfAborted();
  return readLocal();
};
