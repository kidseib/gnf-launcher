/** GOG account state the renderer may read. Tokens never leave the main process. */
export type GogAccountState = "connected" | "expired" | "signed-out" | "error";

export interface GogAccountStatus {
  connected: boolean;
  state: GogAccountState;
  username: string | null;
  userId: string | null;
  expiresAt: string | null;
  libraryCount: number | null;
  lastSyncedAt: string | null;
  error: string | null;
}

export type GogLibraryGameState =
  | "not-installed"
  | "installed"
  | "update-available";

export interface GogLibraryGame {
  objectId: string;
  /** The library key the provider actions expect. */
  libraryObjectId: string;
  title: string;
  installed: boolean;
  executablePath: string | null;
  installFolder: string | null;
  version: string | null;
  latestVersion: string | null;
  state: GogLibraryGameState;
}

export interface GogSignInStart {
  authUrl: string;
}

/** Result of the in-app sign-in window, safe to cross the renderer bridge. */
export type GogSignInResult =
  | { ok: true; libraryImportFailed?: boolean }
  | { ok: false; message: string; cancelled?: boolean };

export interface GogSyncResult {
  imported: number;
  skipped: number;
  games: GogLibraryGame[];
}
