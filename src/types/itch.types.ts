export type ItchImportPhase =
  | "authenticating"
  | "enumerating"
  | "resolving-installs"
  | "finalizing";

export interface ItchImportProgress {
  providerId: string;
  phase: ItchImportPhase;
  processed: number;
  total: number | null;
}

export interface ItchImportResult {
  added: number;
  updated: number;
  owned: number;
  installed: number;
  skipped?: number;
  usedStoredKey?: boolean;
}

/** itch.io account state the renderer may read. The API key never leaves the main process. */
export interface ItchAccountStatus {
  connected: boolean;
  username: string | null;
  userId: string | null;
  gamesCount: number | null;
  lastSyncedAt: string | null;
  /** One actionable sentence, never a raw code. */
  error: string | null;
}

export type ItchLibraryGameState =
  | "not-installed"
  | "installed"
  | "update-available";

export interface ItchLibraryGame {
  objectId: string;
  title: string;
  installed: boolean;
  executablePath: string | null;
  installFolder: string | null;
  /** Build identity of the installed upload. itch has no semver. */
  version: string | null;
  latestVersion: string | null;
  state: ItchLibraryGameState;
}

export interface ItchSyncResult {
  imported: number;
  skipped: number;
  games: ItchLibraryGame[];
}
