import type { GameShop } from "@types";
import type { SaveSyncConfigStore } from "./config.js";

export interface SaveSyncGameRecordPatch {
  freeSaveSyncEnabled?: boolean;
  freeSaveSyncPullBeforeLaunch?: boolean;
}

/**
 * Side effects owned by the launcher, injected so the reconciliation rules can
 * be exercised against real files without booting Electron.
 */
export interface SaveSyncOwnershipDependencies {
  config: SaveSyncConfigStore;
  isProviderActive(): boolean;
  writeLegacyFolder(folderPath: string): Promise<void>;
  updateGameRecord(
    shop: GameShop,
    objectId: string,
    patch: SaveSyncGameRecordPatch
  ): Promise<void>;
}

/**
 * Keeps the built-in preference records and the plugin config current at the
 * same time. One store is authoritative in each mode, but both are updated so
 * a resume or re-activation can never resurrect an older folder or game choice.
 */
export const createSaveSyncOwnership = (
  dependencies: SaveSyncOwnershipDependencies
) => {
  const { config } = dependencies;

  return {
    async selectFolder(folderPath: string): Promise<void> {
      const current = await config.read();
      if (current.mode === "plugin") {
        await config.setFolder(folderPath);
        return;
      }
      await dependencies.writeLegacyFolder(folderPath);
      await config.setFolder(folderPath);
    },

    async setGameEnabled(
      shop: GameShop,
      objectId: string,
      enabled: boolean
    ): Promise<void> {
      if (enabled) await config.setMasterEnabled(true);
      const entry = await config.getGame(shop, objectId);
      await config.setGame(shop, objectId, {
        enabled,
        ...(enabled ? {} : { pullBeforeLaunch: false }),
        settings: {
          ...(entry?.settings ?? {}),
          enabled,
          ...(enabled ? {} : { pullBeforeLaunch: false }),
        },
      });
      await dependencies.updateGameRecord(shop, objectId, {
        freeSaveSyncEnabled: enabled,
        ...(enabled ? {} : { freeSaveSyncPullBeforeLaunch: false }),
      });
    },

    async setPullBeforeLaunch(
      shop: GameShop,
      objectId: string,
      pullBeforeLaunch: boolean
    ): Promise<void> {
      const entry = await config.getGame(shop, objectId);
      await config.setGame(shop, objectId, {
        pullBeforeLaunch,
        settings: {
          ...(entry?.settings ?? {}),
          pullBeforeLaunch,
        },
      });
      await dependencies.updateGameRecord(shop, objectId, {
        freeSaveSyncPullBeforeLaunch: pullBeforeLaunch,
      });
    },

    /**
     * Explicit recovery from a disabled or removed extension. Copies the
     * plugin's latest folder and game choices into the legacy records before
     * the mode flips, so the built-in engine cannot fall back to stale state.
     */
    async resumeBuiltIn(): Promise<boolean> {
      const current = await config.read();
      if (current.mode !== "plugin") return false;
      if (dependencies.isProviderActive()) {
        throw new Error("save-sync/plugin-active");
      }

      if (current.folderPath) {
        await dependencies.writeLegacyFolder(current.folderPath);
      }
      for (const [key, entry] of Object.entries(current.games)) {
        const separator = key.indexOf(":");
        if (separator <= 0) continue;
        const shop = key.slice(0, separator) as GameShop;
        const objectId = key.slice(separator + 1);
        if (!objectId) continue;
        const settings = entry.settings ?? {};
        const enabled =
          typeof settings.enabled === "boolean"
            ? settings.enabled
            : entry.enabled;
        const pullBeforeLaunch =
          typeof settings.pullBeforeLaunch === "boolean"
            ? settings.pullBeforeLaunch
            : entry.pullBeforeLaunch;
        if (
          typeof enabled !== "boolean" &&
          typeof pullBeforeLaunch !== "boolean"
        ) {
          continue;
        }
        await dependencies.updateGameRecord(shop, objectId, {
          ...(typeof enabled === "boolean"
            ? { freeSaveSyncEnabled: enabled }
            : {}),
          ...(typeof pullBeforeLaunch === "boolean"
            ? { freeSaveSyncPullBeforeLaunch: pullBeforeLaunch }
            : {}),
        });
      }

      await config.resumeBuiltIn();
      return true;
    },
  };
};

export type SaveSyncOwnership = ReturnType<typeof createSaveSyncOwnership>;
