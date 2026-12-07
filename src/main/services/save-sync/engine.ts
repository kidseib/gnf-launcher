import os from "node:os";

import type { FreeSaveSyncBackup, GameShop } from "@types";
import { findNewerRemoteBackup } from "../free-save-sync-remote.js";
import type {
  SnapshotIdentity,
  SnapshotMetadata,
  SnapshotStore,
} from "./snapshot-store.js";

/**
 * Captures and applies save files for one game. The production transfer is
 * Ludusavi; tests can use a real filesystem transfer without mocking the
 * engine or the store.
 */
export interface SaveSyncTransfer {
  capture(params: {
    shop: GameShop;
    target: string;
    directory: string;
    winePrefix: string | null;
  }): Promise<{ fileCount: number; totalBytes: number }>;
  apply(params: {
    shop: GameShop;
    target: string;
    directory: string;
    winePrefix: string | null;
    sourceRoot?: string | null;
  }): Promise<void>;
  /** Current local save files, used to detect changes since a snapshot. */
  preview(params: {
    shop: GameShop;
    target: string;
    winePrefix: string | null;
  }): Promise<{ files: string[] } | null>;
}

export interface SaveSyncEngineOptions {
  store: SnapshotStore;
  transfer: SaveSyncTransfer;
  hostname?: string;
  platform?: NodeJS.Platform;
  machineId?: () => Promise<string | null>;
  now?: () => Date;
}

export interface CreateSnapshotOptions extends SnapshotIdentity {
  title: string;
  target: string;
  winePrefix: string | null;
  customSavePath?: string | null;
  label: string | null;
  safety?: boolean;
  allowWhileRunning?: boolean;
  isRunning: boolean;
}

export interface RestoreSnapshotOptions extends SnapshotIdentity {
  target: string;
  winePrefix: string | null;
  backupId: string;
  isRunning: boolean;
  beforeRestore?: boolean;
}

const countFiles = (result: { fileCount: number }) => result.fileCount;

const isNoSavesError = (error: unknown) =>
  error instanceof Error && error.message.includes("no-saves");

export const createSaveSyncEngine = (options: SaveSyncEngineOptions) => {
  const { store, transfer } = options;
  const hostname = options.hostname ?? os.hostname();
  const platform = options.platform ?? process.platform;
  const machineId = options.machineId ?? (async () => null);
  const now = options.now ?? (() => new Date());

  const createSnapshot = async (
    input: CreateSnapshotOptions
  ): Promise<FreeSaveSyncBackup> => {
    if (!input.allowWhileRunning && input.isRunning) {
      throw new Error("save-sync/game-running");
    }

    const id = now().toISOString().replace(/[:.]/g, "-");
    const staging = await store.createStagingDirectory(
      { shop: input.shop, objectId: input.objectId },
      id
    );

    try {
      const result = await transfer.capture({
        shop: input.shop,
        target: input.target,
        directory: staging.directory,
        winePrefix: input.winePrefix,
      });
      if (countFiles(result) === 0) throw new Error("save-sync/no-saves");

      const metadata: SnapshotMetadata = {
        version: 1,
        id,
        createdAt: now().toISOString(),
        label: input.label?.trim().slice(0, 200) || "Manual backup",
        fileCount: result.fileCount,
        totalBytes: result.totalBytes,
        hostname,
        platform,
        machineId: await machineId(),
        ...(input.safety ? { safety: true } : {}),
        shop: input.shop,
        objectId: input.objectId,
        title: input.title,
        winePrefixPath: input.winePrefix,
        customSavePath: input.customSavePath ?? null,
      };
      await store.writeMetadata(staging.directory, metadata);
      // The tree becomes visible only after every file is flushed and the
      // staging directory is renamed. A dropped share leaves no half snapshot.
      await store.publishStaging(staging);
      return {
        id: metadata.id,
        createdAt: metadata.createdAt,
        label: metadata.label,
        fileCount: metadata.fileCount,
        totalBytes: metadata.totalBytes,
        hostname: metadata.hostname,
        platform: metadata.platform,
        machineId: metadata.machineId ?? null,
        ...(metadata.safety ? { safety: true } : {}),
      };
    } catch (error) {
      await store.discardStaging(staging).catch(() => {});
      throw error;
    }
  };

  const restoreSnapshot = async (
    input: RestoreSnapshotOptions
  ): Promise<FreeSaveSyncBackup> => {
    if (input.isRunning) throw new Error("save-sync/game-running");
    const identity = { shop: input.shop, objectId: input.objectId };
    const metadata = await store.read(identity, input.backupId);
    if (!metadata) throw new Error("save-sync/backup-not-found");

    if (input.beforeRestore !== false) {
      await createSnapshot({
        ...identity,
        title: metadata.title,
        target: input.target,
        winePrefix: input.winePrefix,
        label: "Before restore",
        safety: true,
        isRunning: false,
      }).catch((error) => {
        if (!isNoSavesError(error)) throw error;
      });
    }

    await transfer.apply({
      shop: input.shop,
      target: input.target,
      directory: store.backupPath(identity, metadata.id),
      winePrefix: input.winePrefix,
      sourceRoot: metadata.customSavePath ?? null,
    });

    return {
      id: metadata.id,
      createdAt: metadata.createdAt,
      label: metadata.label,
      fileCount: metadata.fileCount,
      totalBytes: metadata.totalBytes,
      hostname: metadata.hostname,
      platform: metadata.platform,
      machineId: metadata.machineId ?? null,
      ...(metadata.safety ? { safety: true } : {}),
    };
  };

  const deleteSnapshot = async (identity: SnapshotIdentity, backupId: string) =>
    store.remove(identity, backupId);

  const getSnapshotMetadata = (identity: SnapshotIdentity, backupId: string) =>
    store.read(identity, backupId);

  const listBackups = (identity: SnapshotIdentity) => store.list(identity);

  const findNewerRemote = async (
    identity: SnapshotIdentity,
    localLastBackupAt: number | null
  ): Promise<FreeSaveSyncBackup | null> =>
    findNewerRemoteBackup(
      await store.list(identity),
      localLastBackupAt,
      hostname,
      await machineId()
    );

  /** True when local files changed after the last snapshot. */
  const hasLocalChangesSince = async (input: {
    shop: GameShop;
    target: string;
    winePrefix: string | null;
    lastBackupAt: Date | null;
    statMtimeMs?: (filePath: string) => Promise<number | null>;
  }): Promise<boolean> => {
    const preview = await transfer.preview({
      shop: input.shop,
      target: input.target,
      winePrefix: input.winePrefix,
    });
    // An unknown local state is not an empty local state. Letting the
    // pre-launch pull proceed could overwrite saves Ludusavi could not read.
    if (!preview) return true;
    if (!input.lastBackupAt) return preview.files.length > 0;

    const statMtimeMs =
      input.statMtimeMs ??
      (async (filePath: string) => {
        const { stat } = await import("node:fs/promises");
        return stat(filePath)
          .then((stats) => stats.mtimeMs)
          .catch(() => null);
      });
    let newestMtime = 0;
    await Promise.all(
      preview.files.map(async (filePath) => {
        const mtime = await statMtimeMs(filePath);
        if (mtime !== null) newestMtime = Math.max(newestMtime, mtime);
      })
    );
    // A save file can be written a moment before metadata lands; one second
    // of tolerance avoids flagging the just-completed snapshot as a conflict.
    return newestMtime > input.lastBackupAt.getTime() + 1000;
  };

  return {
    listBackups,
    createSnapshot,
    restoreSnapshot,
    deleteSnapshot,
    getSnapshotMetadata,
    findNewerRemote,
    hasLocalChangesSince,
  };
};

export type SaveSyncEngine = ReturnType<typeof createSaveSyncEngine>;
