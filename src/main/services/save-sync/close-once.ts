/**
 * A game can be finalized by more than one watcher: the process watcher, the
 * emulator session tracker and the recompilation session all observe the same
 * exit. A session token makes the post-exit save path run once per session
 * even when those watchers race.
 */
export class SaveCloseOnceGate {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly now: () => number = Date.now
  ) {}

  claim(token: string | null | undefined): boolean {
    if (!token) return true;
    const now = this.now();
    for (const [key, at] of this.seen) {
      if (now - at >= this.ttlMs) this.seen.delete(key);
    }
    if (this.seen.has(token)) return false;
    this.seen.set(token, now);
    return true;
  }
}
