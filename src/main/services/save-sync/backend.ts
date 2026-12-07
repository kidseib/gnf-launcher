import type { PluginSaveBackend } from "../../../shared/plugins/types";
import {
  getFreeSaveSyncFolderPath,
  isFreeSaveSyncFolderAvailable,
  prepareFreeSaveSyncFolder,
} from "../free-save-sync-layout.js";

/**
 * A backend owns where snapshots live, not how save files are captured. The
 * snapshot engine stays identical across backends; a later rclone backend can
 * stage into a local root and mirror it without touching the engine.
 */
export interface SaveSyncBackend {
  readonly kind: PluginSaveBackend;
  /** Absolute local root that holds the snapshot tree. */
  resolveRoot(selectedFolder: string): string;
  /** Creates and validates the root, returning its absolute path. */
  prepare(selectedFolder: string): Promise<string>;
  isAvailable(selectedFolder: string | null | undefined): Promise<boolean>;
}

export const folderSaveSyncBackend: SaveSyncBackend = {
  kind: "folder",
  resolveRoot: getFreeSaveSyncFolderPath,
  prepare: prepareFreeSaveSyncFolder,
  isAvailable: isFreeSaveSyncFolderAvailable,
};

const BACKENDS: Record<PluginSaveBackend, SaveSyncBackend> = {
  folder: folderSaveSyncBackend,
};

export const createSaveSyncBackend = (
  kind: PluginSaveBackend
): SaveSyncBackend => {
  const backend = BACKENDS[kind];
  if (!backend) throw new Error("save-sync/backend-not-supported");
  return backend;
};
