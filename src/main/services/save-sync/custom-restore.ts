import fsp from "node:fs/promises";
import path from "node:path";

/**
 * Ludusavi records absolute source paths in its backup mapping, so restoring a
 * custom game on another machine would write to the other machine's folder.
 * Copy the recorded custom-save subtree into this machine's configured path.
 */
export const restoreCustomSnapshot = async (input: {
  backupDirectory: string;
  sourceRoot: string;
  destination: string;
}): Promise<void> => {
  const entries = await fsp.readdir(input.backupDirectory, {
    withFileTypes: true,
  });
  const gameDirectory = entries.find(
    (entry) => entry.isDirectory() && entry.name.startsWith("hydra_")
  );
  if (!gameDirectory) throw new Error("save-sync/backup-source-missing");

  const gameRoot = path.join(input.backupDirectory, gameDirectory.name);
  const drives = (await fsp.readdir(gameRoot, { withFileTypes: true })).filter(
    (entry) => entry.isDirectory() && entry.name.startsWith("drive-")
  );

  const normalized = path.resolve(input.sourceRoot);
  const windows = /^([A-Za-z]):[\\/](.*)$/.exec(normalized);
  const driveName = windows ? `drive-${windows[1].toUpperCase()}` : "drive-0";
  const relative = windows
    ? windows[2].replace(/\\/g, "/")
    : normalized.replace(/^[/\\]+/, "");
  const drive = drives.find((entry) => entry.name === driveName);
  if (!drive) throw new Error("save-sync/backup-source-missing");

  const source = path.join(gameRoot, drive.name, ...relative.split("/"));
  const root = path.resolve(gameRoot, drive.name);
  if (path.relative(root, source).startsWith("..")) {
    throw new Error("save-sync/backup-source-missing");
  }
  const stats = await fsp.stat(source).catch(() => null);
  if (!stats) throw new Error("save-sync/backup-source-missing");

  await fsp.mkdir(path.dirname(input.destination), { recursive: true });
  if (stats.isDirectory()) {
    await fsp.mkdir(input.destination, { recursive: true });
    for (const entry of await fsp.readdir(source, { withFileTypes: true })) {
      await fsp.cp(
        path.join(source, entry.name),
        path.join(input.destination, entry.name),
        {
          recursive: true,
          force: true,
          dereference: false,
        }
      );
    }
    return;
  }
  await fsp.copyFile(source, input.destination);
};
