import fsp from "node:fs/promises";
import path from "node:path";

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

  async createDirectory(identity: SnapshotIdentity, backupId: string) {
    const directory = this.backupPath(identity, backupId);
    await fsp.mkdir(directory, { recursive: true });
    return directory;
  }

  async writeMetadata(directory: string, metadata: SnapshotMetadata) {
    await fsp.writeFile(
      path.join(directory, "metadata.json"),
      JSON.stringify(metadata, null, 2)
    );
  }

  async remove(identity: SnapshotIdentity, backupId: string) {
    await fsp.rm(this.backupPath(identity, backupId), {
      recursive: true,
      force: true,
    });
  }
}
