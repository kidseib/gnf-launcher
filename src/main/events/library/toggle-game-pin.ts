import { updateGameRecord } from "@main/services/game-record-updater";
import { registerEvent } from "../register-event";
import { gamesSublevel, levelKeys } from "@main/level";
import { HydraApi, logger } from "@main/services";
import { shouldSyncLibraryPreferenceToAccount } from "@main/services/library-sync/game-visibility";
import type { GameShop, UserGame } from "@types";

const toggleGamePin = async (
  _event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  pin: boolean
) => {
  const gameKey = levelKeys.game(shop, objectId);
  const game = await gamesSublevel.get(gameKey);
  if (!game) return;

  // Pins are a local library preference. Write them first so itch/custom/
  // launchbox games (and signed-out users) work without a profile.
  await updateGameRecord(gameKey, {
    isPinned: pin,
    pinnedDate: pin ? new Date() : null,
  });

  if (!shouldSyncLibraryPreferenceToAccount(shop, HydraApi.isLoggedIn())) {
    return;
  }

  try {
    if (pin) {
      const response = await HydraApi.put<UserGame>(
        `/profile/games/${shop}/${objectId}/pin`
      );
      await updateGameRecord(gameKey, {
        isPinned: true,
        pinnedDate: response.pinnedDate
          ? new Date(response.pinnedDate)
          : new Date(),
      });
    } else {
      await HydraApi.put(`/profile/games/${shop}/${objectId}/unpin`);
    }
  } catch (error) {
    logger.warn(
      `Failed to sync pin for ${shop}:${objectId}; kept it locally`,
      error
    );
  }
};

registerEvent("toggleGamePin", toggleGamePin);
