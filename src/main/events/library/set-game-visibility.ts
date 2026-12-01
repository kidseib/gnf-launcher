import { updateGameRecord } from "@main/services/game-record-updater";
import { registerEvent } from "../register-event";
import { gamesSublevel, levelKeys } from "@main/level";
import { createGame } from "@main/services/library-sync";
import { HydraApi, logger } from "@main/services";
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

interface VisibilityFlags {
  isHiddenFromOthers: boolean;
  isConcealed: boolean;
}

const setGameVisibility = async (
  _event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  field: "isHiddenFromOthers" | "isConcealed",
  value: boolean
): Promise<VisibilityFlags> => {
  const gameKey = levelKeys.game(shop, objectId);
  const game = await gamesSublevel.get(gameKey);
  if (!game || game.isDeleted) {
    throw new Error("game/not-found-local");
  }

  // Local-first: the library preference is valid even with no network or
  // account. Imported itch/custom/launchbox games are local-only.
  const local: VisibilityFlags = {
    isHiddenFromOthers: Boolean(game.isHiddenFromOthers),
    isConcealed: Boolean(game.isConcealed),
    [field]: value,
  };
  await updateGameRecord(gameKey, local);

  if (!shouldSyncLibraryPreferenceToAccount(shop, HydraApi.isLoggedIn())) {
    return local;
  }

  const path = `/profile/games/${shop}/${objectId}/${field === "isHiddenFromOthers" ? "hide" : "conceal"}`;
  const save = () =>
    value
      ? HydraApi.put<VisibilityFlags>(path)
      : HydraApi.delete<VisibilityFlags>(path);

  try {
    let saved: VisibilityFlags;
    try {
      saved = await save();
    } catch (error) {
      if (!isGameNotFoundError(error)) throw error;
      await createGame(resetAccountScopedGameState(game));
      saved = await save();
    }

    await updateGameRecord(gameKey, {
      isHiddenFromOthers: saved.isHiddenFromOthers,
      isConcealed: saved.isConcealed,
    });

    return saved;
  } catch (error) {
    // The local preference stays authoritative for this installation. A
    // transient profile failure must not make an imported game impossible to
    // hide, and must not look like the action failed.
    logger.warn(
      `Failed to sync visibility for ${shop}:${objectId}; kept it locally`,
      error
    );
    return local;
  }
};

registerEvent("setGameVisibility", setGameVisibility);
