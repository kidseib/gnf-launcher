import fsp from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import type { FreeSaveSyncBackup, GameShop } from "@types";
import {
  getFreeSaveSyncGameRoot,
  validateBackupId,
} from "../free-save-sync-layout.js";

export interface SnapshotMetadata extends FreeSaveSyncBackup {
  version: 1;
  shop: GameShop;
  objectId: string;
  title: string;
  hostname: string;
  platform: string;
  winePrefixPath: string | null;
  customSavePath?: string | null;
  safety?: boolean;
}

export interface SnapshotIdentity {
  shop: GameShop;
  objectId: string;
}

/** A snapshot being written inside the destination, not yet published. */
export interface SnapshotStaging {
  directory: string;
  finalPath: string;
}

const assertMissing = async (target: string) => {
  const exists = await fsp
    .stat(target)
    .then(() => true)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
  if (exists) throw new Error("save-sync/snapshot-exists");
};

/** Flush every staged save file before the directory is renamed into place. */
const flushStagedTree = async (directory: string): Promise<void> => {
  const entries = await fsp.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await flushStagedTree(entryPath);
      continue;
    }
    if (!entry.isFile()) continue;
    // Windows requires a writable handle for FlushFileBuffers; a read-only
    // handle returns EPERM even though the staged file itself is writable.
    const handle = await fsp.open(entryPath, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
};

/** Directory fsync is not available on every Windows/share filesystem. */
const syncDirectoryBestEffort = async (directory: string) => {
  try {
    const handle = await fsp.open(directory, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // The file flushes and atomic rename still protect against a partial tree.
  }
};

const toSummary = (metadata: SnapshotMetadata): FreeSaveSyncBackup => ({
  id: metadata.id,
  createdAt: metadata.createdAt,
  label: metadata.label,
  fileCount: metadata.fileCount,
  totalBytes: metadata.totalBytes,
  hostname: metadata.hostname,
  platform: metadata.platform,
  machineId: metadata.machineId ?? null,
  ...(metadata.safety ? { safety: true } : {}),
});

/**
 * Filesystem layout for snapshots under one resolved backend root. Every path
 * is derived through the validated layout helpers so a crafted game id or
 * backup id cannot escape the root.
 */
export class SnapshotStore {
  constructor(readonly root: string) {}

  gameRoot(identity: SnapshotIdentity) {
    return getFreeSaveSyncGameRoot(this.root, identity.shop, identity.objectId);
  }

  backupPath(identity: SnapshotIdentity, backupId: string) {
    return path.join(this.gameRoot(identity), validateBackupId(backupId));
  }

  async list(identity: SnapshotIdentity): Promise<FreeSaveSyncBackup[]> {
    const root = this.gameRoot(identity);
    let entries;
    try {
      entries = await fsp.readdir(root, { withFileTypes: true });
    } catch {
      return [];
    }

    const backups: FreeSaveSyncBackup[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        validateBackupId(entry.name);
      } catch {
        continue;
      }
      const metadata = await this.read(identity, entry.name);
      if (metadata) backups.push(toSummary(metadata));
    }
    return backups.sort((left, right) => right.id.localeCompare(left.id));
  }

  async read(
    identity: SnapshotIdentity,
    backupId: string
  ): Promise<SnapshotMetadata | null> {
    try {
      const parsed = JSON.parse(
        await fsp.readFile(
          path.join(this.backupPath(identity, backupId), "metadata.json"),
          "utf8"
        )
      ) as Partial<SnapshotMetadata>;
      if (
        parsed.version !== 1 ||
        typeof parsed.id !== "string" ||
        typeof parsed.createdAt !== "string" ||
        typeof parsed.fileCount !== "number" ||
        typeof parsed.totalBytes !== "number"
      ) {
        return null;
      }
      return parsed as SnapshotMetadata;
    } catch {
      return null;
    }
  }

  /**
   * Stages inside the destination filesystem so the final rename is atomic.
   * The final path must not exist: a snapshot is never overwritten in place.
   */
  async createStagingDirectory(
    identity: SnapshotIdentity,
    backupId: string
  ): Promise<SnapshotStaging> {
    const finalPath = this.backupPath(identity, backupId);
    await fsp.mkdir(this.gameRoot(identity), { recursive: true });
    await assertMissing(finalPath);
    const directory = path.join(
      this.gameRoot(identity),
      `.staging-${backupId}-${randomUUID()}`
    );
    await fsp.mkdir(directory);
    return { directory, finalPath };
  }

  /** Flushes the staged tree, then publishes it with one rename. */
  async publishStaging(staging: SnapshotStaging) {
    await flushStagedTree(staging.directory);
    await assertMissing(staging.finalPath);
    await fsp.rename(staging.directory, staging.finalPath);
    await syncDirectoryBestEffort(path.dirname(staging.finalPath));
  }

  async discardStaging(staging: SnapshotStaging) {
    await fsp.rm(staging.directory, { recursive: true, force: true });
  }

  async writeMetadata(directory: string, metadata: SnapshotMetadata) {
    const target = path.join(directory, "metadata.json");
    const temporary = `${target}.${randomUUID()}.tmp`;
    const handle = await fsp.open(temporary, "w", 0o600);
    try {
      await handle.writeFile(JSON.stringify(metadata, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fsp.rename(temporary, target);
  }

  async remove(identity: SnapshotIdentity, backupId: string) {
    await fsp.rm(this.backupPath(identity, backupId), {
      recursive: true,
      force: true,
    });
  }
}
