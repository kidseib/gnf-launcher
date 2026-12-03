import { registerEvent } from "../register-event";
import { UpdateManager } from "@main/services/update-manager";

const downloadUpdate = async (_event: Electron.IpcMainInvokeEvent) => {
  return UpdateManager.downloadAvailableUpdate();
};

registerEvent("downloadUpdate", downloadUpdate);
