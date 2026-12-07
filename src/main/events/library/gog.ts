import type {
  GogAccountStatus,
  GogLibraryGame,
  GogSignInStart,
  GogSyncResult,
} from "@types";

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
import { redactGogSecrets } from "@main/services/gog/gog-auth-callback";
import {
  closeGogSignInWindow,
  openGogSignInWindow,
} from "@main/services/gog/gog-auth-window";
import { logger } from "@main/services/logger";
import { pluginService } from "@main/services/plugins/plugin-service";
import { WindowManager } from "@main/services/window-manager";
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

/**
 * GOG's own provider pulls the owned catalogue through `hydra.gog.library`,
 * which is the same main-process client used by the settings card. Importing
 * it right after linking is what puts the games (with their artwork and
 * install actions) in Library and search without a second click.
 */
const importGogProvider = async () => {
  const result = await pluginService.importProvider(
    GOG_PLUGIN_ID,
    GOG_PROVIDER_ID
  );
  // The provider writes straight to the games store; Library and search only
  // reload on this event, so without it a freshly linked account would look
  // empty until the next manual navigation.
  WindowManager.sendToAppWindows("on-library-batch-complete");
  return result;
};

const completeAndImport = async (code: string) => {
  const status = await completeGogSignIn(code);
  try {
    await importGogProvider();
  } catch (error) {
    // Linking succeeded and is saved; a failed catalogue pull must not turn
    // that into a failed sign-in. The card's Sync retries the import.
    logger.warn(
      `[gog] library import after sign-in failed: ${redactGogSecrets(
        error instanceof Error ? error.message : String(error)
      )}`
    );
  }
  return status;
};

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
      notifyCancelled: () =>
        notifyGogSignInFinished({
          ok: false,
          message: "GOG sign-in was cancelled.",
          cancelled: true,
        }),
      afterConnected: async () => {
        try {
          await importGogProvider();
        } catch (error) {
          logger.warn(
            `[gog] library import after sign-in failed: ${redactGogSecrets(
              error instanceof Error ? error.message : String(error)
            )}`
          );
          // The account is linked, but the catalogue did not arrive. Say so
          // instead of leaving an empty Library with a success message.
          notifyGogSignInFinished({ ok: true, libraryImportFailed: true });
        }
      },
    }).catch((error) => {
      logger.warn(
        `[gog] sign-in window could not open: ${redactGogSecrets(
          error instanceof Error ? error.message : String(error)
        )}`
      );
      notifyGogSignInFinished({
        ok: false,
        message:
          "GNF could not open GOG's sign-in window. Try again from Integrations.",
      });
    });
  } catch (error) {
    // Opening GOG in the system browser always ends on GOG's white return
    // page with no way to hand the code back, so there is no browser fallback:
    // report the failure and let the user retry the in-app window.
    logger.warn(
      `[gog] sign-in window unavailable: ${redactGogSecrets(
        error instanceof Error ? error.message : String(error)
      )}`
    );
    notifyGogSignInFinished({
      ok: false,
      message:
        "GNF could not open GOG's sign-in window. Try again from Integrations.",
    });
  }
  return { authUrl };
});

registerEvent("completeGogSignIn", async (event, code: string) => {
  guard(event);
  try {
    return await completeAndImport(String(code ?? ""));
  } catch (error) {
    throw new Error(describeGogError(error));
  }
});

registerEvent("signOutGog", async (event): Promise<GogAccountStatus> => {
  guard(event);
  return signOutGog();
});

/** The card's Cancel button closes the window the main process opened. */
registerEvent("cancelGogSignIn", async (event) => {
  guard(event);
  closeGogSignInWindow();
  return true;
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
    const result = await importGogProvider();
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
