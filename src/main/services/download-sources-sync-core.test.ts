import assert from "node:assert/strict";
import { test } from "node:test";

import type { DownloadSource } from "@types";
import {
  removeStoredDownloadSources,
  syncDownloadSourcesCore,
  withDownloadSourcesWrite,
} from "./download-sources-sync-core.js";

const source = (id: string, overrides: Partial<DownloadSource> = {}) =>
  ({
    id,
    url: `https://example.com/${id}`,
    name: id,
    fingerprint: "old",
    status: "matched",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }) as DownloadSource;

const memoryStore = (initial: DownloadSource[]) => {
  const entries = new Map(initial.map((item) => [item.id, item]));
  return {
    entries,
    readAll: async () => [...entries.values()],
    readOne: async (key: string) =>
      entries.get(key) as DownloadSource | undefined,
    writeOne: async (key: string, value: DownloadSource) => {
      entries.set(key, value);
    },
  };
};

test("an empty source list skips the sync request", async () => {
  let posts = 0;
  const store = memoryStore([]);
  const result = await syncDownloadSourcesCore({
    ...store,
    postSync: async () => {
      posts += 1;
      return [];
    },
  });
  assert.equal(result, true);
  assert.equal(posts, 0);
});

test("the sync merges existing sources and keeps removed ones removed", async () => {
  const store = memoryStore([source("a")]);
  await syncDownloadSourcesCore({
    ...store,
    postSync: async (ids) => {
      assert.deepEqual(ids, ["a"]);
      return [
        { id: "a", fingerprint: "new", extra: true },
        { id: "removed-meanwhile", fingerprint: "new" },
        { fingerprint: "no id" },
      ];
    },
  });
  assert.deepEqual(store.entries.get("a"), {
    ...source("a"),
    fingerprint: "new",
    extra: true,
  });
  assert.equal(store.entries.has("removed-meanwhile"), false);
});

test("a source removed while the sync request ran stays removed", async () => {
  const store = memoryStore([source("a")]);
  let answer: (value: unknown) => void = () => undefined;
  const response = new Promise((resolve) => {
    answer = resolve;
  });

  const sync = syncDownloadSourcesCore({
    ...store,
    postSync: () => response,
  });

  await new Promise<void>((resolve) => setImmediate(resolve));
  await removeStoredDownloadSources(
    { removeAll: false, downloadSourceId: "a" },
    {
      clear: async () => store.entries.clear(),
      del: async (key: string) => {
        store.entries.delete(key);
      },
    }
  );

  answer([{ id: "a", fingerprint: "new" }]);
  await sync;
  assert.equal(store.entries.has("a"), false);
});

test("sync writes and removals run one at a time in order", async () => {
  const order: string[] = [];
  const first = withDownloadSourcesWrite(async () => {
    order.push("first-start");
    await new Promise<void>((resolve) => setImmediate(resolve));
    order.push("first-end");
  });
  const second = withDownloadSourcesWrite(async () => {
    order.push("second");
  });
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first-start", "first-end", "second"]);
});

test("a sync answer that is not a list fails", async () => {
  const store = memoryStore([source("a")]);
  await assert.rejects(
    syncDownloadSourcesCore({
      ...store,
      postSync: async () => ({ error: "not a list" }),
    }),
    /not a list/
  );
});
