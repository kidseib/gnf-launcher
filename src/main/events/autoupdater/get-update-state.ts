import { registerEvent } from "../register-event";
import { UpdateManager } from "@main/services/update-manager";

const getUpdateState = async (_event: Electron.IpcMainInvokeEvent) => {
  return UpdateManager.getUpdateState();
};

registerEvent("getUpdateState", getUpdateState);
