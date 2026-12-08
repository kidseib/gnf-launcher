import { dialog, shell } from "electron";

import { FreeSaveSync } from "@main/services/free-save-sync";
import { pluginService } from "@main/services/plugins/plugin-service";
import { SAVE_SYNC_SHIPPED } from "../../../shared/save-sync-feature";
import type { GameShop } from "@types";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

const registerSaveSyncEvent = (...args: Parameters<typeof registerEvent>) => {
  if (SAVE_SYNC_SHIPPED) registerEvent(...args);
};

const CORE_SHOPS: readonly GameShop[] = [
  "steam",
  "epic",
  "itch",
  "custom",
  "launchbox",
];

const assertGameIdentity = (
  event: Electron.IpcMainInvokeEvent,
  shop: unknown,
  objectId: unknown
): void => {
  assertTrustedRendererSender(event, {
    errorMessage: "save-sync-ipc-untrusted",
  });
  if (!CORE_SHOPS.includes(shop as GameShop)) {
    throw new Error("save-sync/invalid-shop");
  }
  if (
    typeof objectId !== "string" ||
    objectId.length === 0 ||
    objectId.length > 500
  ) {
    throw new Error("save-sync/invalid-game");
  }
};

const readOverview = async (shop: GameShop, objectId: string) =>
  FreeSaveSync.getOverview(
    shop,
    objectId,
    await pluginService.getSaveSyncExtensionInfo()
  );

const getFreeSaveSyncOverview = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string
) => {
  assertGameIdentity(event, shop, objectId);
  const overview = await readOverview(shop, objectId);
  const schema = await pluginService.getActiveSaveProviderSchema();
  if (!schema) return overview;
  return {
    ...overview,
    perGameSettings: schema,
    gameSettings: await FreeSaveSync.getGameSettings(shop, objectId),
  };
};

const selectFreeSaveSyncFolder = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string
) => {
  assertGameIdentity(event, shop, objectId);
  const result = await dialog.showOpenDialog({
    title: "Choose a save synchronization folder",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return readOverview(shop, objectId);
  }
  await FreeSaveSync.selectFolder(result.filePaths[0]!);
  return readOverview(shop, objectId);
};

const selectFreeSaveSyncSuggestedFolder = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  suggestionId: string
) => {
  assertGameIdentity(event, shop, objectId);
  if (typeof suggestionId !== "string" || suggestionId.length > 200) {
    throw new Error("save-sync/invalid-folder-suggestion");
  }
  await FreeSaveSync.selectSuggestedFolder(suggestionId);
  return readOverview(shop, objectId);
};

const selectFreeSaveSyncSavePath = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  kind: "file" | "folder"
) => {
  assertGameIdentity(event, shop, objectId);
  if (kind !== "file" && kind !== "folder") {
    throw new Error("save-sync/invalid-save-path-kind");
  }
  const result = await dialog.showOpenDialog({
    title:
      kind === "file"
        ? "Choose this game's save file"
        : "Choose this game's save folder",
    properties: [kind === "file" ? "openFile" : "openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return readOverview(shop, objectId);
  }
  await FreeSaveSync.setCustomSavePath(shop, objectId, result.filePaths[0]!);
  return readOverview(shop, objectId);
};

const openFreeSaveSyncFolder = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string
) => {
  assertGameIdentity(event, shop, objectId);
  const overview = await readOverview(shop, objectId);
  if (!overview.folderConfigured || !overview.folderPath) {
    throw new Error("save-sync/folder-not-configured");
  }
  const error = await shell.openPath(overview.folderPath);
  if (error) throw new Error(`save-sync/open-folder-failed: ${error}`);
};

const clearFreeSaveSyncSavePath = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.setCustomSavePath(shop, objectId, null);
  return readOverview(shop, objectId);
};

const createFreeSaveSyncBackup = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  label: string | null
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.createBackup(
    shop,
    objectId,
    typeof label === "string" ? label : null
  );
  return readOverview(shop, objectId);
};

const restoreFreeSaveSyncBackup = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  backupId: string
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.restoreBackup(shop, objectId, backupId);
  return readOverview(shop, objectId);
};

const deleteFreeSaveSyncBackup = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  backupId: string
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.deleteBackup(shop, objectId, backupId);
  return readOverview(shop, objectId);
};

const setFreeSaveSyncEnabled = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  enabled: boolean
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.setEnabled(shop, objectId, enabled === true);
  if (enabled === true) {
    const providerId = await pluginService.getActiveSaveProviderId();
    if (providerId) {
      const settings = await pluginService.getSettings(providerId);
      if (settings.enabled !== true) {
        await pluginService
          .setSettings(providerId, { ...settings, enabled: true })
          .catch(() => {});
      }
    }
  }
  return readOverview(shop, objectId);
};

const setFreeSaveSyncPullBeforeLaunch = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  pullBeforeLaunch: boolean
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.setPullBeforeLaunch(
    shop,
    objectId,
    pullBeforeLaunch === true
  );
  return readOverview(shop, objectId);
};

registerSaveSyncEvent("getFreeSaveSyncOverview", getFreeSaveSyncOverview, {
  jsonSafeResult: true,
});
registerSaveSyncEvent("selectFreeSaveSyncFolder", selectFreeSaveSyncFolder, {
  jsonSafeResult: true,
});
registerSaveSyncEvent(
  "selectFreeSaveSyncSuggestedFolder",
  selectFreeSaveSyncSuggestedFolder,
  { jsonSafeResult: true }
);
registerSaveSyncEvent(
  "selectFreeSaveSyncSavePath",
  selectFreeSaveSyncSavePath,
  {
    jsonSafeResult: true,
  }
);
registerSaveSyncEvent("clearFreeSaveSyncSavePath", clearFreeSaveSyncSavePath, {
  jsonSafeResult: true,
});
registerSaveSyncEvent("openFreeSaveSyncFolder", openFreeSaveSyncFolder, {
  jsonSafeResult: true,
});
registerSaveSyncEvent("createFreeSaveSyncBackup", createFreeSaveSyncBackup, {
  jsonSafeResult: true,
});
registerSaveSyncEvent("restoreFreeSaveSyncBackup", restoreFreeSaveSyncBackup, {
  jsonSafeResult: true,
});
registerSaveSyncEvent("deleteFreeSaveSyncBackup", deleteFreeSaveSyncBackup, {
  jsonSafeResult: true,
});
registerSaveSyncEvent("setFreeSaveSyncEnabled", setFreeSaveSyncEnabled, {
  jsonSafeResult: true,
});
registerSaveSyncEvent(
  "setFreeSaveSyncPullBeforeLaunch",
  setFreeSaveSyncPullBeforeLaunch,
  { jsonSafeResult: true }
);
registerSaveSyncEvent(
  "setFreeSaveSyncPluginSettings",
  async (
    event: Electron.IpcMainInvokeEvent,
    shop: GameShop,
    objectId: string,
    settings: unknown
  ) => {
    assertGameIdentity(event, shop, objectId);
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      throw new Error("save-sync/invalid-settings");
    }
    await pluginService.setGameSaveSettings(
      shop,
      objectId,
      settings as Record<string, string | boolean>
    );
    return getFreeSaveSyncOverview(event, shop, objectId);
  },
  { jsonSafeResult: true }
);
