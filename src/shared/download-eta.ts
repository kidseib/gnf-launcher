//! The time a download still needs, from its average speed over the last
//! seconds: the instant speed jumps around, and a torrent that only trades
//! protocol messages would need centuries at it.
//!
//! Ported from upstream hydralauncher/hydra (80d2ac213, 183218d60).

export const ETA_WINDOW_MS = 30_000;
/** Less history than this says little: the instant speed stands in. */
export const ETA_MIN_HISTORY_MS = 5_000;
/** Samples this far apart say nothing about the speed now (the PC slept). */
export const ETA_MAX_GAP_MS = 15_000;
/** Past this an estimate means nothing. */
export const ETA_LONGEST_MS = 30 * 24 * 60 * 60 * 1000;
/** `timeRemaining` of a download that got nothing for a whole window. */
export const ETA_STALLED = Number.POSITIVE_INFINITY;
/** `timeRemaining` while there is no estimate. */
export const ETA_UNKNOWN = -1;

export type DownloadEta =
  | { kind: "unknown" }
  | { kind: "stalled" }
  | { kind: "very-long" }
  /** Milliseconds left. */
  | { kind: "in"; ms: number };

export const classifyDownloadEta = (
  timeRemaining: number | null | undefined
): DownloadEta => {
  if (typeof timeRemaining !== "number" || Number.isNaN(timeRemaining)) {
    return { kind: "unknown" };
  }
  if (timeRemaining === ETA_STALLED) return { kind: "stalled" };
  if (timeRemaining > ETA_LONGEST_MS) return { kind: "very-long" };
  if (timeRemaining > 0) return { kind: "in", ms: Math.trunc(timeRemaining) };
  return { kind: "unknown" };
};

const atSpeed = (remaining: number, bytesPerSecond: number) =>
  bytesPerSecond > 0 ? (remaining / bytesPerSecond) * 1000 : ETA_UNKNOWN;

interface EtaSample {
  at: number;
  bytes: number;
}

/** The active download's recent byte counts. */
export class DownloadEtaMeter {
  private id = "";
  private samples: EtaSample[] = [];

  /** Forgets the past: a download starts or resumes. */
  public reset() {
    this.samples = [];
  }

  /** Milliseconds left for download `id`, `ETA_UNKNOWN` or `ETA_STALLED`. */
  public update(
    id: string,
    total: number,
    completed: number,
    speed: number,
    now = Date.now()
  ): number {
    const last = this.samples[this.samples.length - 1];
    const anotherRun =
      this.id !== id ||
      (last !== undefined &&
        (completed < last.bytes || now - last.at > ETA_MAX_GAP_MS));
    if (anotherRun) {
      this.id = id;
      this.samples = [];
    }
    this.samples.push({ at: now, bytes: completed });
    // one sample as old as the window stays, so the history covers it
    while (
      this.samples.length > 2 &&
      now - this.samples[1].at >= ETA_WINDOW_MS
    ) {
      this.samples.shift();
    }
    const remaining = total - completed;
    if (total <= 0 || remaining < 0) return ETA_UNKNOWN;
    const first = this.samples[0];
    const history = now - first.at;
    if (history < ETA_MIN_HISTORY_MS) return atSpeed(remaining, speed);
    const gained = completed - first.bytes;
    if (gained <= 0 && history >= ETA_WINDOW_MS && remaining > 0) {
      return ETA_STALLED;
    }
    return atSpeed(remaining, gained / (history / 1000));
  }
}
