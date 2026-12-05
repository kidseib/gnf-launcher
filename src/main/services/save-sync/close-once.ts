/**
 * A game can be finalized by more than one watcher: the process watcher, the
 * emulator session tracker and the recompilation session all observe the same
 * exit. A session token makes the post-exit save path run once per session
 * even when those watchers race.
 */
export class SaveCloseOnceGate {
  private readonly seen = new Map<string, number>();
  private readonly lastByGame = new Map<string, number>();
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly overlapMs = 10_000,
    private readonly now: () => number = Date.now
  ) {}

  claim(token: string | null | undefined, gameKey?: string): boolean {
    const now = this.now();
    for (const [key, at] of this.seen) {
      if (now - at >= this.ttlMs) this.seen.delete(key);
    }
    for (const [key, at] of this.lastByGame) {
      if (now - at >= this.ttlMs) this.lastByGame.delete(key);
    }
    if (token && this.seen.has(token)) return false;
    if (gameKey) {
      if (this.inFlight.has(gameKey)) return false;
      const last = this.lastByGame.get(gameKey);
      if (last !== undefined && now - last < this.overlapMs) return false;
      this.lastByGame.set(gameKey, now);
      this.inFlight.add(gameKey);
    }
    if (token) this.seen.set(token, now);
    return true;
  }

  release(gameKey: string): void {
    this.inFlight.delete(gameKey);
  }
}
