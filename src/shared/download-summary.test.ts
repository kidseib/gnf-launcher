import assert from "node:assert/strict";
import test from "node:test";

import { summarizeDownloads } from "./download-summary.js";

test("no queue means no running downloads", () => {
  assert.deepEqual(summarizeDownloads([]), { count: 0, progress: 0 });
  assert.deepEqual(
    summarizeDownloads([
      { status: "complete", progress: 1 },
      { status: "paused", progress: 0.4 },
      { status: "seeding", progress: 1 },
    ]),
    { count: 0, progress: 0 }
  );
});

test("active and waiting downloads count with their average progress", () => {
  assert.deepEqual(
    summarizeDownloads([
      { status: "active", progress: 0.5 },
      { status: "waiting", progress: 0.25 },
      { status: "complete", progress: 1 },
    ]),
    { count: 2, progress: 38 }
  );
});

test("progress is clamped and unusable values count as zero", () => {
  assert.deepEqual(
    summarizeDownloads([
      { status: "active", progress: 1.4 },
      { status: "active", progress: -0.2 },
      { status: "active", progress: null },
      { status: "active", progress: Number.NaN },
    ]),
    { count: 4, progress: 25 }
  );
});

test("a download without a status is ignored", () => {
  assert.deepEqual(summarizeDownloads([{ status: null, progress: 0.9 }]), {
    count: 0,
    progress: 0,
  });
});
