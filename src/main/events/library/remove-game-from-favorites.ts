import { updateGameRecord } from "@main/services/game-record-updater";
import { registerEvent } from "../register-event";
import { gamesSublevel, levelKeys } from "@main/level";
import { HydraApi } from "@main/services";
import { shouldSyncLibraryPreferenceToAccount } from "@main/services/library-sync/game-visibility";
import type { GameShop } from "@types";

const removeGameFromFavorites = async (
  _event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string
) => {
  const gameKey = levelKeys.game(shop, objectId);

  const game = await gamesSublevel.get(gameKey);
  if (!game) return;

  if (shouldSyncLibraryPreferenceToAccount(shop, HydraApi.isLoggedIn())) {
    HydraApi.put(`/profile/games/${shop}/${objectId}/unfavorite`).catch(
      () => {}
    );
  }

  try {
    await updateGameRecord(gameKey, {
      favorite: false,
    });
  } catch (error) {
    throw new Error(`Failed to update game favorite status: ${error}`);
  }
};

registerEvent("removeGameFromFavorites", removeGameFromFavorites);
