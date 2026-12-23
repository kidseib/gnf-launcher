import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classifyDownloadEta,
  DownloadEtaMeter,
  ETA_LONGEST_MS,
  ETA_STALLED,
  ETA_UNKNOWN,
} from "./download-eta.js";

const GB = 1e9;

/** Feeds one byte count every 2 seconds; returns the last answer. */
const run = (
  meter: DownloadEtaMeter,
  start: number,
  counts: Iterable<number>
) => {
  let last = ETA_UNKNOWN;
  let index = 0;
  for (const bytes of counts) {
    const at = start + 2000 * index;
    last = meter.update("a", 60 * GB, bytes, 1, at);
    index += 1;
  }
  return last;
};

describe("DownloadEtaMeter", () => {
  it("averages the window", () => {
    const counts = Array.from(
      { length: 40 },
      (_, i) => Math.floor(i / 2) * 20e6
    );
    const left = run(new DownloadEtaMeter(), 0, counts);
    const expected = ((60 * GB - 19 * 20e6) / 5e6) * 1000;
    assert.ok(
      Math.abs(left / expected - 1) < 0.1,
      `left=${left} expected=${expected}`
    );
  });

  it("reports no bytes for a window as stalled", () => {
    const start = 0;
    assert.equal(
      run(
        new DownloadEtaMeter(),
        start,
        Array.from({ length: 8 }, () => GB)
      ),
      ETA_UNKNOWN
    );
    assert.equal(
      run(
        new DownloadEtaMeter(),
        start,
        Array.from({ length: 20 }, () => GB)
      ),
      ETA_STALLED
    );
    assert.deepEqual(classifyDownloadEta(ETA_STALLED), { kind: "stalled" });
  });

  it("forgets the old run on a new download, pause or restart from zero", () => {
    const meter = new DownloadEtaMeter();
    run(
      meter,
      0,
      Array.from({ length: 20 }, () => GB)
    );
    const later = 600_000;
    for (const [id, bytes, expected] of [
      ["a", GB, ((2 * GB - GB) / GB) * 1000],
      ["b", GB, ((2 * GB - GB) / GB) * 1000],
      ["b", 0, ((2 * GB) / GB) * 1000],
    ] as const) {
      const left = meter.update(id, 2 * GB, bytes, GB, later);
      assert.equal(left, expected);
    }
  });

  it("a short pause does not count after a reset", () => {
    const meter = new DownloadEtaMeter();
    const start = 0;
    run(
      meter,
      start,
      Array.from({ length: 20 }, (_, i) => i * 20e6)
    );
    meter.reset();
    const resumed = start + 48_000;
    const left = run(
      meter,
      resumed,
      Array.from({ length: 10 }, (_, i) => (20 + i) * 20e6)
    );
    assert.equal(left, ((60 * GB - 29 * 20e6) / 10e6) * 1000);
  });
});

describe("classifyDownloadEta", () => {
  it("separates unknown, stalled, very long and concrete times", () => {
    assert.deepEqual(classifyDownloadEta(undefined), { kind: "unknown" });
    assert.deepEqual(classifyDownloadEta(null), { kind: "unknown" });
    assert.deepEqual(classifyDownloadEta(ETA_UNKNOWN), { kind: "unknown" });
    assert.deepEqual(classifyDownloadEta(0), { kind: "unknown" });
    assert.deepEqual(classifyDownloadEta(Number.NaN), { kind: "unknown" });
    assert.deepEqual(classifyDownloadEta(ETA_STALLED), { kind: "stalled" });
    assert.deepEqual(classifyDownloadEta(86_400_000), {
      kind: "in",
      ms: 86_400_000,
    });
    assert.deepEqual(classifyDownloadEta(ETA_LONGEST_MS), {
      kind: "in",
      ms: ETA_LONGEST_MS,
    });
    const century = 100 * 365 * 86_400_000;
    assert.deepEqual(classifyDownloadEta(4 * century), { kind: "very-long" });
  });
});
