export class SteamSyncAbortedError extends Error {
  constructor() {
    super("steam-sync-aborted");
    this.name = "SteamSyncAbortedError";
  }
}

export class SteamSyncInProgressError extends Error {
  constructor() {
    super("steam-sync-in-progress");
    this.name = "SteamSyncInProgressError";
  }
}

export class SteamPrivateProfileError extends Error {
  constructor() {
    super("steam-profile-private");
    this.name = "SteamPrivateProfileError";
  }
}

export class SteamRateLimitedError extends Error {
  constructor() {
    super("profile/steam-rate-limited");
    this.name = "SteamRateLimitedError";
  }
}

/**
 * Steam's own installation could not supply a library, and GNF had no web
 * session to try instead. Each case has its own message so the card can name
 * the problem: nothing installed, nobody signed in, or an account that owns
 * nothing locally.
 */
export type SteamLocalLibraryFailure =
  | "no-steam-installation"
  | "steam-signed-out"
  | "steam-library-empty";

export class SteamLocalLibraryError extends Error {
  constructor(public readonly failure: SteamLocalLibraryFailure) {
    super(failure);
    this.name = "SteamLocalLibraryError";
  }
}

export class SteamSyncRunNotPendingError extends Error {
  constructor() {
    super("steam-sync-run-not-pending");
    this.name = "SteamSyncRunNotPendingError";
  }
}

export { SteamSessionRequiredError } from "./steam-store-session-config.js";
export { SteamWebApiHttpError } from "./steam-web-api.js";

export class SteamAccountMismatchError extends Error {
  constructor() {
    super("steam-account-mismatch");
    this.name = "SteamAccountMismatchError";
  }
}

export const isSteamSyncAbortError = (error: unknown) => {
  if (error instanceof SteamSyncAbortedError) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ERR_CANCELED"
  ) {
    return true;
  }

  return false;
};
