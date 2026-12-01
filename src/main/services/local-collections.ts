import { randomUUID } from "node:crypto";

import type { GameCollection, LocalGameCollection } from "@types";
import { gamesSublevel, localCollectionsSublevel } from "@main/level";
import { HydraApi, logger } from "@main/services";
import {
  pickLibraryCollectionPositions,
  getLibraryCollectionIds,
} from "@shared";
import { updateGameRecord } from "@main/services/game-record-updater";
import { createGame } from "@main/services/library-sync";
import { resetAccountScopedGameState } from "@main/services/library-sync/game-visibility";
import {
  assertUniqueCollectionName,
  normalizeCollectionName,
} from "./local-collections-rules";

const normalizeName = (name: unknown): string => normalizeCollectionName(name);

const listLocal = async () =>
  (await localCollectionsSublevel.iterator().all())
    .map(([, collection]) => collection)
    .filter((collection) => !collection.deletedAt);

const countGames = async (collectionId: string) => {
  let count = 0;
  for await (const [, game] of gamesSublevel.iterator()) {
    if (game.isDeleted) continue;
    if (getLibraryCollectionIds(game).includes(collectionId)) count += 1;
  }
  return count;
};

const assertUniqueName = async (name: string, exceptId?: string) => {
  assertUniqueCollectionName(await listLocal(), name, exceptId);
};

const saveLocal = async (
  collection: LocalGameCollection
): Promise<LocalGameCollection> => {
  await localCollectionsSublevel.put(collection.id, collection);
  return collection;
};

const toPublic = async (
  collection: LocalGameCollection
): Promise<GameCollection> => ({
  id: collection.id,
  name: collection.name,
  gamesCount: await countGames(collection.id),
});

const isRemoteCollectionId = (id: string) => !id.startsWith("local-");

/**
 * Local definitions are always the source for names. When signed in, remote
 * collections are mirrored into the local store too, so a signed-out launch
 * still shows the user's collections.
 */
export const getLibraryCollections = async (): Promise<GameCollection[]> => {
  if (HydraApi.isLoggedIn()) {
    try {
      const remote = await HydraApi.get<GameCollection[]>(
        "/profile/games/collections"
      );
      if (Array.isArray(remote)) {
        for (const collection of remote) {
          if (
            typeof collection?.id !== "string" ||
            typeof collection.name !== "string"
          ) {
            continue;
          }
          if (collection.id.startsWith("local-")) continue;
          const existing = await localCollectionsSublevel.get(collection.id);
          // A local deletion is authoritative; do not resurrect the remote
          // entry merely because its delete request was offline.
          if (existing?.deletedAt) continue;
          if (existing?.pendingRemoteRename) {
            try {
              await HydraApi.put(
                `/profile/games/collections/${collection.id}`,
                { name: existing.name }
              );
              await saveLocal({
                ...existing,
                pendingRemoteRename: false,
                updatedAt: new Date().toISOString(),
              });
            } catch (error) {
              logger.warn("Could not retry a local collection rename", error);
            }
            continue;
          }
          await saveLocal({
            id: collection.id,
            name: collection.name,
            createdAt: existing?.createdAt ?? new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      }
    } catch (error) {
      logger.warn(
        "Could not load account collections; using local definitions",
        error
      );
    }
  }

  const collections = await listLocal();
  const publicCollections = await Promise.all(collections.map(toPublic));
  return publicCollections.sort((left, right) =>
    left.name.localeCompare(right.name)
  );
};

export const createLibraryCollection = async (
  rawName: string
): Promise<GameCollection> => {
  const name = normalizeName(rawName);
  await assertUniqueName(name);

  let id = `local-${randomUUID()}`;
  if (HydraApi.isLoggedIn()) {
    try {
      const remote = await HydraApi.post<GameCollection>(
        "/profile/games/collections",
        { name }
      );
      if (remote?.id && typeof remote.id === "string") id = remote.id;
    } catch (error) {
      logger.warn(
        "Could not create the collection online; keeping it local",
        error
      );
    }
  }

  const now = new Date().toISOString();
  const collection = await saveLocal({
    id,
    name,
    createdAt: now,
    updatedAt: now,
  });
  return toPublic(collection);
};

export const renameLibraryCollection = async (
  id: string,
  rawName: string
): Promise<GameCollection> => {
  const name = normalizeName(rawName);
  const existing = await localCollectionsSublevel.get(id);
  if (!existing || existing.deletedAt) {
    throw new Error("game/collection-not-found");
  }
  await assertUniqueName(name, id);

  // A remote collection renamed offline must not lose the local name when
  // the next account load returns the old one.
  let pendingRemoteRename = isRemoteCollectionId(id);
  if (HydraApi.isLoggedIn() && pendingRemoteRename) {
    try {
      await HydraApi.put(`/profile/games/collections/${id}`, { name });
      pendingRemoteRename = false;
    } catch (error) {
      logger.warn("Collection rename kept locally; account sync failed", error);
    }
  }

  const updated = await saveLocal({
    ...existing,
    name,
    pendingRemoteRename,
    updatedAt: new Date().toISOString(),
  });

  return toPublic(updated);
};

const removeAssignment = async (gameKey: string, collectionId: string) => {
  const game = await gamesSublevel.get(gameKey);
  if (!game) return;
  const collectionIds = getLibraryCollectionIds(game).filter(
    (candidate) => candidate !== collectionId
  );
  await updateGameRecord(gameKey, (latest) => ({
    collectionIds,
    collectionPositions: pickLibraryCollectionPositions(
      latest.collectionPositions,
      collectionIds
    ),
  }));

  if (HydraApi.isLoggedIn() && ["steam", "epic"].includes(game.shop)) {
    try {
      await HydraApi.put(
        `/profile/games/${game.shop}/${game.objectId}/collection`,
        { collectionIds }
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        (error as { response?: { data?: { message?: unknown } } }).response
          ?.data?.message === "game/not-found"
      ) {
        try {
          await createGame(resetAccountScopedGameState(game));
          await HydraApi.put(
            `/profile/games/${game.shop}/${game.objectId}/collection`,
            { collectionIds }
          );
        } catch (retryError) {
          logger.warn("Could not sync collection removal", retryError);
        }
      } else {
        logger.warn("Could not sync collection removal", error);
      }
    }
  }
};

export const deleteLibraryCollection = async (id: string): Promise<void> => {
  const existing = await localCollectionsSublevel.get(id);
  if (!existing || existing.deletedAt) {
    throw new Error("game/collection-not-found");
  }

  for await (const [gameKey, game] of gamesSublevel.iterator()) {
    if (getLibraryCollectionIds(game).includes(id)) {
      await removeAssignment(gameKey, id);
    }
  }

  await saveLocal({
    ...existing,
    deletedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  if (HydraApi.isLoggedIn() && isRemoteCollectionId(id)) {
    try {
      await HydraApi.delete(`/profile/games/collections/${id}`);
    } catch (error) {
      logger.warn("Collection deleted locally; account sync failed", error);
    }
  }
};
