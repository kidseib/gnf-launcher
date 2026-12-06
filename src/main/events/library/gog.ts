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
  notifyGogSignInFinished,
  signOutGog,
} from "@main/services/gog";
import { openGogSignInWindow } from "@main/services/gog/gog-auth-window";
import { logger } from "@main/services/logger";
import { pluginService } from "@main/services/plugins/plugin-service";
import {
  GOG_LIBRARY_PREFIX,
  GOG_PLUGIN_ID,
  GOG_PROVIDER_ID,
} from "../../../shared/plugins/gog.js";
import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

export { GOG_PLUGIN_ID, GOG_PROVIDER_ID };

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
 * Starts GOG sign-in. GOG's own success page never shows the code, so a
 * browser tab dead-ends on it (a white page) while GNF waits. GNF opens the
 * sign-in in a window it controls, catches GOG's return itself, exchanges the
 * code in the main process and brings GNF back to the front. The code box
 * stays as a fallback for a sign-in finished in another browser.
 */
registerEvent("startGogSignIn", async (event): Promise<GogSignInStart> => {
  guard(event);
  const authUrl = getGogAuthUrl();
  // A fixture run delivers the code to the fixture server, not to a window.
  if (isGogFixtureMode()) return { authUrl };

  try {
    void openGogSignInWindow({
      authUrl,
      complete: (code) => completeGogSignIn(code),
      notifyConnected: () => notifyGogSignInFinished({ ok: true }),
      notifyError: (message) => notifyGogSignInFinished({ ok: false, message }),
    }).catch((error) => {
      logger.warn("[gog] sign-in window could not open", error);
    });
  } catch (error) {
    // Without an in-app window the code box is the only way in, so the page
    // is opened in the user's browser for them to finish there and paste back.
    logger.warn("[gog] falling back to the system browser", error);
    await shell.openExternal(authUrl);
  }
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
      games: withGames(await getGogLibraryEntries({ refresh: true })),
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
