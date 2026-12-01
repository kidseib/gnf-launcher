import { updateGameRecord } from "@main/services/game-record-updater";
import { registerEvent } from "../register-event";
import { createGame } from "@main/services/library-sync";
import { gamesSublevel, levelKeys } from "@main/level";
import { HydraApi, logger } from "@main/services";
import { pickLibraryCollectionPositions } from "@shared";
import {
  resetAccountScopedGameState,
  shouldSyncLibraryPreferenceToAccount,
} from "@main/services/library-sync/game-visibility";
import type { GameShop } from "@types";

const isGameNotFoundError = (error: unknown) => {
  if (typeof error !== "object" || error === null) return false;

  const response = (error as { response?: { data?: { message?: unknown } } })
    .response;

  return response?.data?.message === "game/not-found";
};

const assignGameToCollection = async (
  _event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  collectionIds: string[]
) => {
  const gameKey = levelKeys.game(shop, objectId);
  const game = await gamesSublevel.get(gameKey);

  if (!game) {
    throw new Error("game/not-found-local");
  }

  // Keep membership locally first. Imported itch/custom/launchbox entries are
  // never known to the profile API, and a network failure must not discard the
  // user's collection change.
  await updateGameRecord(gameKey, (latest) => ({
    collectionIds,
    collectionPositions: pickLibraryCollectionPositions(
      latest.collectionPositions,
      collectionIds
    ),
  }));

  if (!shouldSyncLibraryPreferenceToAccount(shop, HydraApi.isLoggedIn())) {
    return;
  }

  try {
    const syncCollection = () =>
      HydraApi.put(`/profile/games/${shop}/${objectId}/collection`, {
        collectionIds,
      });

    try {
      await syncCollection();
    } catch (error) {
      if (!isGameNotFoundError(error)) throw error;
      await createGame(resetAccountScopedGameState(game));
      await syncCollection();
    }
  } catch (error) {
    logger.warn(
      `Failed to sync collections for ${shop}:${objectId}; kept them locally`,
      error
    );
  }
};

registerEvent("assignGameToCollection", assignGameToCollection);
