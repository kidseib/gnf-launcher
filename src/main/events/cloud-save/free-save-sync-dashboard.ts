import { dialog, shell } from "electron";

import { FreeSaveSync } from "@main/services/free-save-sync";
import { pluginService } from "@main/services/plugins/plugin-service";
import { SAVE_SYNC_SHIPPED } from "../../../shared/save-sync-feature";
import type { GameShop } from "@types";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

const CORE_SHOPS: readonly GameShop[] = [
  "steam",
  "epic",
  "itch",
  "custom",
  "launchbox",
];

const assertTrusted = (event: Electron.IpcMainInvokeEvent) =>
  assertTrustedRendererSender(event, {
    errorMessage: "save-sync-ipc-untrusted",
  });

const readDashboard = async () =>
  FreeSaveSync.getDashboard(await pluginService.getSaveSyncExtensionInfo());

const assertGameIdentity = (
  event: Electron.IpcMainInvokeEvent,
  shop: unknown,
  objectId: unknown
): void => {
  assertTrusted(event);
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

const getSaveSyncDashboard = async (event: Electron.IpcMainInvokeEvent) => {
  assertTrusted(event);
  return readDashboard();
};

const setSaveSyncMasterEnabled = async (
  event: Electron.IpcMainInvokeEvent,
  enabled: boolean
) => {
  assertTrusted(event);
  if (typeof enabled !== "boolean")
    throw new Error("save-sync/invalid-settings");

  // The master switch is authoritative for every manager and is independent
  // of the extension's own installed/enabled choice. Never toggle the optional
  // extension here: a deliberately disabled extension must stay optional while
  // the built-in engine runs, not be silently re-enabled.
  await FreeSaveSync.setMasterEnabled(enabled);
  return readDashboard();
};

const setSaveSyncGameEnabled = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  enabled: boolean
) => {
  assertGameIdentity(event, shop, objectId);
  if (typeof enabled !== "boolean")
    throw new Error("save-sync/invalid-settings");
  await FreeSaveSync.setEnabled(shop, objectId, enabled);
  return readDashboard();
};

const retrySaveSyncGame = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string
) => {
  assertGameIdentity(event, shop, objectId);
  await FreeSaveSync.createBackup(shop, objectId, "Retry from Settings");
  return readDashboard();
};

const resumeSaveSyncBuiltIn = async (event: Electron.IpcMainInvokeEvent) => {
  assertTrusted(event);
  await FreeSaveSync.resumeBuiltIn();
  return readDashboard();
};

const selectSaveSyncFolder = async (event: Electron.IpcMainInvokeEvent) => {
  assertTrusted(event);
  const result = await dialog.showOpenDialog({
    title: "Choose a save synchronization folder",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return readDashboard();
  }
  await FreeSaveSync.selectFolder(result.filePaths[0]!);
  return readDashboard();
};

const selectSaveSyncSuggestedFolder = async (
  event: Electron.IpcMainInvokeEvent,
  suggestionId: string
) => {
  assertTrusted(event);
  if (typeof suggestionId !== "string" || suggestionId.length > 200) {
    throw new Error("save-sync/invalid-folder-suggestion");
  }
  await FreeSaveSync.selectSuggestedFolder(suggestionId);
  return readDashboard();
};

const testSaveSyncFolder = async (
  event: Electron.IpcMainInvokeEvent,
  folderPath: string
) => {
  assertTrusted(event);
  if (typeof folderPath !== "string" || folderPath.length > 4096) {
    throw new Error("save-sync/invalid-folder");
  }
  return FreeSaveSync.testFolder(folderPath);
};

const openSaveSyncFolder = async (event: Electron.IpcMainInvokeEvent) => {
  assertTrusted(event);
  const dashboard = await readDashboard();
  if (!dashboard.folderPath) throw new Error("save-sync/folder-not-configured");
  const error = await shell.openPath(dashboard.folderPath);
  if (error) throw new Error(`save-sync/open-folder-failed: ${error}`);
};

if (SAVE_SYNC_SHIPPED) {
  registerEvent("getSaveSyncDashboard", getSaveSyncDashboard, {
    jsonSafeResult: true,
  });
  registerEvent("setSaveSyncMasterEnabled", setSaveSyncMasterEnabled, {
    jsonSafeResult: true,
  });
  registerEvent("setSaveSyncGameEnabled", setSaveSyncGameEnabled, {
    jsonSafeResult: true,
  });
  registerEvent("retrySaveSyncGame", retrySaveSyncGame, {
    jsonSafeResult: true,
  });
  registerEvent("resumeSaveSyncBuiltIn", resumeSaveSyncBuiltIn, {
    jsonSafeResult: true,
  });
  registerEvent("selectSaveSyncFolder", selectSaveSyncFolder, {
    jsonSafeResult: true,
  });
  registerEvent(
    "selectSaveSyncSuggestedFolder",
    selectSaveSyncSuggestedFolder,
    { jsonSafeResult: true }
  );
  registerEvent("testSaveSyncFolder", testSaveSyncFolder, {
    jsonSafeResult: true,
  });
  registerEvent("openSaveSyncFolder", openSaveSyncFolder, {
    jsonSafeResult: true,
  });
}
