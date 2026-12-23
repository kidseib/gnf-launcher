import { downloadSourcesSublevel } from "@main/level";
import type { DownloadSource } from "@types";
import { HydraApi } from "./hydra-api";
import {
  removeStoredDownloadSources,
  syncDownloadSourcesCore,
  withDownloadSourcesWrite,
} from "./download-sources-sync-core";

export { withDownloadSourcesWrite };

const store = {
  readAll: () =>
    downloadSourcesSublevel.values().all() as Promise<DownloadSource[]>,
  readOne: (key: string) =>
    downloadSourcesSublevel.get(key) as Promise<DownloadSource | undefined>,
  writeOne: (key: string, source: DownloadSource) =>
    downloadSourcesSublevel.put(key, source),
};

/** Refreshes the stored download sources from the API. */
export const syncDownloadSources = (): Promise<boolean> =>
  syncDownloadSourcesCore({
    ...store,
    postSync: (ids) =>
      HydraApi.post<unknown>(
        "/download-sources/sync",
        { ids },
        { needsAuth: false }
      ),
  });

/** Removes one or all stored download sources. */
export const removeDownloadSourceEntries = (
  removeAll: boolean,
  downloadSourceId?: string
): Promise<void> =>
  removeStoredDownloadSources(
    { removeAll, downloadSourceId },
    {
      clear: () => downloadSourcesSublevel.clear(),
      del: (key) => downloadSourcesSublevel.del(key),
    }
  );
