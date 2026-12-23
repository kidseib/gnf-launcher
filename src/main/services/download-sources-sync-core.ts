import type { DownloadSource } from "@types";

// Removals, adds and sync writes run one at a time, so a sync cannot restore
// a source removed while its request ran.
let downloadSourcesWrites: Promise<unknown> = Promise.resolve();

export const withDownloadSourcesWrite = <T>(
  write: () => Promise<T>
): Promise<T> => {
  const result = downloadSourcesWrites.then(write, write);
  downloadSourcesWrites = result.catch(() => undefined);
  return result;
};

export interface DownloadSourcesSyncStore {
  readAll: () => Promise<DownloadSource[]>;
  readOne: (key: string) => Promise<DownloadSource | undefined>;
  writeOne: (key: string, source: DownloadSource) => Promise<unknown>;
}

export interface DownloadSourcesSyncDeps extends DownloadSourcesSyncStore {
  postSync: (ids: string[]) => Promise<unknown>;
}

/**
 * Merges the sync answer into the stored sources. Each answer rewrites only
 * a source that still exists: a source removed while the request ran stays
 * removed.
 */
export const applyDownloadSourcesSync = async (
  updated: unknown,
  store: DownloadSourcesSyncStore
): Promise<number> => {
  if (!Array.isArray(updated)) {
    throw new Error("The download sources sync answer is not a list.");
  }

  let merged = 0;
  await withDownloadSourcesWrite(async () => {
    for (const entry of updated) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const source = entry as Partial<DownloadSource> & Record<string, unknown>;
      const id = source.id;
      if (typeof id !== "string" && typeof id !== "number") continue;
      const key = String(id);
      const current = await store.readOne(key);
      if (!current) continue;
      await store.writeOne(key, { ...current, ...source });
      merged += 1;
    }
  });
  return merged;
};

/** Refreshes the stored download sources from the API; skips an empty list. */
export const syncDownloadSourcesCore = async (
  deps: DownloadSourcesSyncDeps
): Promise<boolean> => {
  const sources = await deps.readAll();
  if (!sources.length) return true;

  const updated = await deps.postSync(sources.map((source) => source.id));
  await applyDownloadSourcesSync(updated, deps);
  return true;
};

export interface DownloadSourcesRemovalStore {
  clear: () => Promise<unknown>;
  del: (key: string) => Promise<unknown>;
}

/** Removes one or all stored sources, serialized with sync writes. */
export const removeStoredDownloadSources = (
  {
    removeAll,
    downloadSourceId,
  }: { removeAll: boolean; downloadSourceId?: string },
  store: DownloadSourcesRemovalStore
): Promise<void> =>
  withDownloadSourcesWrite(async () => {
    if (removeAll) {
      await store.clear();
    } else if (downloadSourceId) {
      await store.del(downloadSourceId);
    }
  });
