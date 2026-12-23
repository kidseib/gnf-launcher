import { syncDownloadSources } from "@main/services/download-sources-sync";
import { registerEvent } from "../register-event";

const syncDownloadSourcesHandler = async () => {
  await syncDownloadSources();
};

registerEvent("syncDownloadSources", syncDownloadSourcesHandler);
