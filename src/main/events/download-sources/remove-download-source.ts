import { HydraApi } from "@main/services";
import { removeDownloadSourceEntries } from "@main/services/download-sources-sync";
import { registerEvent } from "../register-event";

const removeDownloadSource = async (
  _event: Electron.IpcMainInvokeEvent,
  removeAll = false,
  downloadSourceId?: string
) => {
  const params = new URLSearchParams({
    all: removeAll.toString(),
  });

  if (downloadSourceId) params.set("downloadSourceId", downloadSourceId);

  if (HydraApi.isLoggedIn() && HydraApi.hasActiveSubscription()) {
    void HydraApi.delete(`/profile/download-sources?${params.toString()}`);
  }

  await removeDownloadSourceEntries(removeAll, downloadSourceId);
};

registerEvent("removeDownloadSource", removeDownloadSource);
