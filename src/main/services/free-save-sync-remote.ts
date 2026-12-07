import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

import type { FreeSaveSyncBackup } from "@types";

const MACHINE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const machineIdCache = new Map<string, Promise<string>>();

/**
 * Stable identity for this Hydra installation, persisted under userData. Two
 * PCs may share a hostname (or a user may rename one), so the hostname alone
 * cannot decide whether a snapshot came from another machine.
 */
export const getFreeSaveSyncMachineId = (
  directory: string
): Promise<string> => {
  const cached = machineIdCache.get(directory);
  if (cached) return cached;

  const resolved = (async () => {
    const filePath = path.join(directory, "save-sync-machine-id");
    try {
      const existing = (await fsp.readFile(filePath, "utf8")).trim();
      if (MACHINE_ID_PATTERN.test(existing)) return existing;
    } catch {
      // First run or a removed file: create a new identity below.
    }

    await fsp.mkdir(directory, { recursive: true });
    const machineId = randomUUID();
    try {
      // `wx` makes two simultaneous first calls agree on one identity.
      await fsp.writeFile(filePath, machineId, { mode: 0o600, flag: "wx" });
      return machineId;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const existing = (await fsp.readFile(filePath, "utf8")).trim();
      if (MACHINE_ID_PATTERN.test(existing)) return existing;

      // A crash-truncated file must not disable Save Sync permanently. Replace
      // it atomically, then return what another writer may have installed.
      const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
      await fsp.writeFile(temporary, machineId, { mode: 0o600 });
      await fsp.rename(temporary, filePath);
      const repaired = (await fsp.readFile(filePath, "utf8")).trim();
      return MACHINE_ID_PATTERN.test(repaired) ? repaired : machineId;
    }
  })();

  machineIdCache.set(directory, resolved);
  resolved.catch(() => machineIdCache.delete(directory));
  return resolved;
};

/**
 * A cloud folder is shared between machines, so a snapshot can be newer than
 * the last one this PC made. Offer it explicitly instead of overwriting it or
 * silently restoring it. Snapshot lists are newest-first.
 */
export const isSnapshotFromAnotherMachine = (
  backup: Pick<FreeSaveSyncBackup, "hostname" | "machineId">,
  hostname: string,
  machineId: string | null = null
): boolean =>
  machineId && backup.machineId
    ? backup.machineId !== machineId
    : backup.hostname !== hostname;

export const findNewerRemoteBackup = (
  backups: readonly FreeSaveSyncBackup[],
  localLastBackupAt: number | null,
  hostname: string,
  machineId: string | null = null
): FreeSaveSyncBackup | null =>
  backups.find((backup) => {
    if (backup.safety) return false;
    return (
      isSnapshotFromAnotherMachine(backup, hostname, machineId) &&
      (localLastBackupAt === null ||
        new Date(backup.createdAt).getTime() > localLastBackupAt)
    );
  }) ?? null;
