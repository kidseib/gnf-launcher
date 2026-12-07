import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import type { GameShop } from "@types";

export const SAVE_SYNC_FOLDER_NAME = "Hydra Save Sync";
export const BACKUP_ID_PATTERN = /^\d{4}-\d{2}-\d{2}T[\d-]+Z$/;

export const getFreeSaveSyncFolderPath = (selectedFolder: string) =>
  path.join(path.resolve(selectedFolder), SAVE_SYNC_FOLDER_NAME);

/**
 * The selected folder may be a fresh cloud-drive directory. Create the Hydra
 * child immediately so the first backup is not blocked by a missing directory.
 */
export const prepareFreeSaveSyncFolder = async (
  selectedFolder: string
): Promise<string> => {
  const resolved = path.resolve(selectedFolder);
  const stats = await fsp.stat(resolved);
  if (!stats.isDirectory()) throw new Error("save-sync/not-a-directory");

  const folder = getFreeSaveSyncFolderPath(resolved);
  await fsp.mkdir(folder, { recursive: true });
  const writable = await fsp
    .access(folder, fs.constants.W_OK)
    .then(() => true)
    .catch(() => false);
  if (!writable) throw new Error("save-sync/folder-not-writable");
  return folder;
};

/** Availability means the selected parent is reachable and writable; the child
 * can be recreated on demand if a cloud client removed it. */
export const isFreeSaveSyncFolderAvailable = async (
  selectedFolder: string | null | undefined
): Promise<boolean> => {
  if (!selectedFolder) return false;
  try {
    const resolved = path.resolve(selectedFolder);
    if (!(await fsp.stat(resolved)).isDirectory()) return false;
    const child = getFreeSaveSyncFolderPath(resolved);
    const childStats = await fsp.stat(child).catch(() => null);
    if (childStats && !childStats.isDirectory()) return false;
    await fsp.access(resolved, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * Ludusavi identifies catalogued Steam/Epic games by their store id. Custom,
 * itch and LaunchBox records use local ids, so look those up by title instead
 * and let the user bind a save file or folder when automatic lookup misses.
 */
export const getFreeSaveSyncLudusaviName = (game: {
  shop: GameShop;
  objectId: string;
  title?: string | null;
}) => {
  if (game.shop === "steam" || game.shop === "epic") return game.objectId;
  return game.title?.trim() || game.objectId;
};

/** A stable Ludusavi custom-game key; display titles can collide or change. */
export const getFreeSaveSyncOverrideKey = (game: {
  shop: GameShop;
  objectId: string;
}) => `hydra:${game.shop}:${game.objectId}`;

/** Use the explicit binding when present, otherwise the manifest lookup name. */
export const resolveFreeSaveSyncLudusaviTarget = (
  game: { shop: GameShop; objectId: string; title?: string | null },
  customSavePath: string | null
) =>
  customSavePath
    ? getFreeSaveSyncOverrideKey(game)
    : getFreeSaveSyncLudusaviName(game);

export const getFreeSaveSyncGameRoot = (
  folder: string,
  shop: GameShop,
  objectId: string
) => {
  if (!objectId || objectId === "." || objectId === "..") {
    throw new Error("save-sync/invalid-game");
  }
  const root = path.resolve(folder);
  const gameRoot = path.resolve(root, shop, encodeURIComponent(objectId));
  const relative = path.relative(root, gameRoot);
  if (
    relative.length === 0 ||
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error("save-sync/invalid-game-path");
  }
  return gameRoot;
};

export const validateBackupId = (id: string): string => {
  if (!BACKUP_ID_PATTERN.test(id)) throw new Error("save-sync/invalid-backup");
  return id;
};
