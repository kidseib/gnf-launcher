import type { GameShop } from "../../../types/game.types.js";
import type { SaveSyncState } from "../../../shared/plugins/save-sync-state.js";
import {
  isHydraAutomaticSyncPaused,
  resolveHydraAutomaticSync,
} from "../../../shared/plugins/save-sync-hydra.js";

export interface HydraPauseGateDependencies {
  getState(): Promise<SaveSyncState>;
  getGameConfig(game: {
    shop: GameShop;
    objectId: string;
    freeSaveSyncEnabled?: boolean;
    freeSaveSyncPullBeforeLaunch?: boolean;
  }): Promise<{ enabled?: boolean; pullBeforeLaunch?: boolean }>;
  isFolderAvailable(): Promise<boolean>;
}

/**
 * The actual gate used by `shouldKeepHydraAutomaticSyncPaused`. Keeping the
 * reads injectable lets a test exercise the same wiring, not only the pure
 * policy helper.
 */
export const createHydraPauseGate =
  (dependencies: HydraPauseGateDependencies) =>
  async (game: {
    shop: GameShop;
    objectId: string;
    freeSaveSyncEnabled?: boolean;
    freeSaveSyncPullBeforeLaunch?: boolean;
  }): Promise<boolean> => {
    const [state, config, folderAvailable] = await Promise.all([
      dependencies.getState(),
      dependencies.getGameConfig(game),
      dependencies.isFolderAvailable(),
    ]);
    return isHydraAutomaticSyncPaused(
      resolveHydraAutomaticSync(state, config.enabled === true, folderAvailable)
    );
  };
