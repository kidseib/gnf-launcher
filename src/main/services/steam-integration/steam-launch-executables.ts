import path from "node:path";
import { getSteamLibraryFolders, getSteamLocation } from "../steam";
import { steamSyncLogger } from "../logger";
import {
  loadSteamAppInfoFromSteam,
  type SteamAppInfo,
} from "./steam-app-info-core";
import {
  listInstalledSteamApps,
  type InstalledSteamApp,
} from "./steam-installation-core";

export const getSteamAppInfoPath = async (): Promise<string | null> => {
  const steamLocation = await getSteamLocation().catch(() => null);

  return steamLocation
    ? path.join(steamLocation, "appcache", "appinfo.vdf")
    : null;
};

export const loadSteamAppInfo = async (
  appIds: Iterable<string>
): Promise<Map<string, SteamAppInfo>> => {
  const steamLocation = await getSteamLocation().catch(() => null);
  if (!steamLocation) return new Map();

  try {
    return await loadSteamAppInfoFromSteam(steamLocation, appIds);
  } catch (error) {
    steamSyncLogger.error(
      `Failed to read Steam app info from ${steamLocation}`,
      error
    );
    return new Map();
  }
};

export const getInstalledSteamApps = async (): Promise<InstalledSteamApp[]> =>
  listInstalledSteamApps(await getSteamLibraryFolders().catch(() => []));
