import { app } from "electron";
import { registerEvent } from "../register-event";
import updater from "electron-updater";
import { UpdateManager } from "@main/services/update-manager";
import { logger } from "@main/services/logger";

const { autoUpdater } = updater;

export const restartAndInstallUpdate = () => {
  if (!UpdateManager.canInstallDownloadedUpdate()) {
    logger.warn(
      "Refusing to install an update that was not approved and downloaded"
    );
    return;
  }
  autoUpdater.removeAllListeners();
  if (app.isPackaged) {
    autoUpdater.quitAndInstall(false);
  }
};

const restartAndInstallUpdateEvent = async (
  _event: Electron.IpcMainInvokeEvent
) => restartAndInstallUpdate();

registerEvent("restartAndInstallUpdate", restartAndInstallUpdateEvent);
