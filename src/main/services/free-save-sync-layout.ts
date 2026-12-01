import path from "node:path";

import type { GameShop } from "@types";

export const SAVE_SYNC_FOLDER_NAME = "Hydra Save Sync";
export const BACKUP_ID_PATTERN = /^\d{4}-\d{2}-\d{2}T[\d-]+Z$/;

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
