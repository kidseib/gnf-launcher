import type {
  GogAccountStatus,
  GogLibraryGame,
  GogSignInStart,
  GogSyncResult,
} from "@types";
import { shell } from "electron";

import {
  completeGogSignIn,
  describeGogError,
  getGogAccountStatus,
  getGogAuthUrl,
  getGogInstallDestination,
  getGogLibraryEntries,
  isGogFixtureMode,
  signOutGog,
} from "@main/services/gog";
import { pluginService } from "@main/services/plugins/plugin-service";
import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

export const GOG_PLUGIN_ID = "gg.gamesnotfound.gog";
export const GOG_PROVIDER_ID = "gg.gamesnotfound.gog.library";
/** SDK 3 custom-shop providers namespace their library keys this way. */
const GOG_LIBRARY_PREFIX = `${GOG_PLUGIN_ID}_${GOG_PROVIDER_ID}_`;

const guard = (event: Electron.IpcMainInvokeEvent) =>
  assertTrustedRendererSender(event, { errorMessage: "gog-ipc-untrusted" });

const withGames = (
  entries: Awaited<ReturnType<typeof getGogLibraryEntries>>
): GogLibraryGame[] =>
  entries.map((entry) => ({
    ...entry,
    libraryObjectId: `${GOG_LIBRARY_PREFIX}${entry.objectId}`,
  }));

registerEvent("getGogAccountStatus", async (event) => {
  guard(event);
  return getGogAccountStatus();
});

/**
 * Opens GOG's sign-in page in the user's browser. The page shows a code; the
 * user pastes it back into GNF, which exchanges it for tokens in the main
 * process only.
 */
registerEvent("startGogSignIn", async (event): Promise<GogSignInStart> => {
  guard(event);
  const authUrl = getGogAuthUrl();
  // A fixture run has no real browser step, so no window is opened for it.
  if (!isGogFixtureMode()) await shell.openExternal(authUrl);
  return { authUrl };
});

registerEvent("completeGogSignIn", async (event, code: string) => {
  guard(event);
  try {
    return await completeGogSignIn(String(code ?? ""));
  } catch (error) {
    throw new Error(describeGogError(error));
  }
});

registerEvent("signOutGog", async (event): Promise<GogAccountStatus> => {
  guard(event);
  return signOutGog();
});

registerEvent("getGogLibrary", async (event, refresh?: boolean) => {
  guard(event);
  try {
    return withGames(await getGogLibraryEntries({ refresh: refresh === true }));
  } catch (error) {
    throw new Error(describeGogError(error));
  }
});

/** Imports the GOG catalogue through the provider so it lands in the library. */
registerEvent("syncGogLibrary", async (event): Promise<GogSyncResult> => {
  guard(event);
  try {
    const result = await pluginService.importProvider(
      GOG_PLUGIN_ID,
      GOG_PROVIDER_ID
    );
    return {
      imported: result.added + result.updated,
      skipped: result.skipped,
      games: withGames(await getGogLibraryEntries()),
    };
  } catch (error) {
    throw new Error(describeGogError(error));
  }
});

const requireObjectId = (value: unknown) => {
  const objectId = typeof value === "string" ? value.trim() : "";
  if (!/^[1-9]\d{0,19}$/.test(objectId)) throw new Error("gog/invalid-game");
  return objectId;
};

const runGameAction = async (
  action: "install" | "update" | "uninstall",
  objectId: string
) => {
  await pluginService.runProviderAction(
    GOG_PLUGIN_ID,
    GOG_PROVIDER_ID,
    action,
    `${GOG_LIBRARY_PREFIX}${objectId}`,
    // A first install goes into GNF's own GOG root. An update keeps the folder
    // already recorded for the game, so a user's chosen/previous folder is not
    // silently moved by reinstalling.
    action === "install"
      ? { destination: getGogInstallDestination(objectId) }
      : {}
  );
  return withGames(await getGogLibraryEntries());
};

registerEvent("installGogGame", async (event, objectId: string) => {
  guard(event);
  return runGameAction("install", requireObjectId(objectId));
});

registerEvent("updateGogGame", async (event, objectId: string) => {
  guard(event);
  return runGameAction("update", requireObjectId(objectId));
});

registerEvent("uninstallGogGame", async (event, objectId: string) => {
  guard(event);
  return runGameAction("uninstall", requireObjectId(objectId));
});
