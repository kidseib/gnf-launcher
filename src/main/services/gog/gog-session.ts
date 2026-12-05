/**
 * GOG session storage.
 *
 * The session blob (tokens included) is handed to an injected cipher, which the
 * Electron wiring backs with `safeStorage`. Nothing here touches the disk
 * directly, so the store is testable without Electron and there is no code path
 * that writes a token as plain JSON.
 */

export interface GogSession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string | null;
  userId: string | null;
  username: string;
}

export interface GogSessionIo {
  /** Returns the stored ciphertext, or null when nothing is stored. */
  read(): Promise<string | null>;
  write(ciphertext: string): Promise<void>;
  clear(): Promise<void>;
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

const isSession = (value: unknown): value is GogSession => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const session = value as Record<string, unknown>;
  return (
    typeof session.accessToken === "string" &&
    session.accessToken.length > 0 &&
    (session.refreshToken === null ||
      typeof session.refreshToken === "string") &&
    (session.expiresAt === null || typeof session.expiresAt === "string") &&
    (session.userId === null || typeof session.userId === "string") &&
    typeof session.username === "string" &&
    session.username.length > 0
  );
};

export class GogSessionStore {
  private readonly io: GogSessionIo;

  constructor(io: GogSessionIo) {
    this.io = io;
  }

  async load(): Promise<GogSession | null> {
    let ciphertext: string | null;
    try {
      ciphertext = await this.io.read();
    } catch {
      return null;
    }
    if (!ciphertext) return null;
    try {
      const parsed: unknown = JSON.parse(this.io.decrypt(ciphertext));
      return isSession(parsed) ? parsed : null;
    } catch {
      // A profile restored on another machine, or a rotated OS key, cannot
      // decrypt the blob. Treat it as signed out instead of crashing.
      return null;
    }
  }

  async save(session: GogSession): Promise<void> {
    await this.io.write(this.io.encrypt(JSON.stringify(session)));
  }

  async clear(): Promise<void> {
    await this.io.clear();
  }
}

/**
 * The states the Integrations card and Home chip distinguish. `error` means a
 * refresh failed for a recoverable reason (offline, rate limit, GOG outage)
 * and the encrypted credentials are still stored; `expired` means GOG rejected
 * them and the user has to sign in again.
 */
export type GogAccountState = "connected" | "expired" | "signed-out" | "error";

/** Session status the renderer may see: never a token. */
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

export const describeGogSessionState = (
  session: GogSession | null,
  extra: Partial<GogAccountStatus> = {}
): GogAccountStatus => {
  const state = extra.state ?? (session ? "connected" : "signed-out");
  return {
    connected: Boolean(session) && state === "connected",
    state,
    // A failed refresh keeps the last known name so the card can say which
    // account needs attention without pretending it is currently connected.
    username: extra.username ?? session?.username ?? null,
    userId: session?.userId ?? null,
    expiresAt: session?.expiresAt ?? null,
    libraryCount: extra.libraryCount ?? null,
    lastSyncedAt: extra.lastSyncedAt ?? null,
    error: extra.error ?? null,
  };
};

export const isGogSessionExpired = (
  session: GogSession,
  now = Date.now()
): boolean => {
  if (!session.expiresAt) return false;
  const expiresAt = Date.parse(session.expiresAt);
  if (Number.isNaN(expiresAt)) return false;
  // Refresh a minute early so a long library read never fails mid-way.
  return expiresAt - 60_000 <= now;
};
