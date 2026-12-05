import type { ItchLibraryGame, ItchSyncResult } from "@types";

import {
  connectItchAccount,
  describeItchActionError,
  disconnectItchAccount,
  getItchAccountStatus,
  getItchInstalledEntries,
  getItchLibraryEntries,
  refreshItchAccount,
} from "@main/services/itch";
import { pluginService } from "@main/services/plugins/plugin-service";
import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

export const ITCH_PLUGIN_ID = "org.hydra.itch";
export const ITCH_PROVIDER_ID = "org.hydra.itch.provider";

const guard = (event: Electron.IpcMainInvokeEvent) =>
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });

const withGames = (
  entries: Awaited<ReturnType<typeof getItchLibraryEntries>>
): ItchLibraryGame[] => entries;

const requireObjectId = (value: unknown) => {
  const objectId = typeof value === "string" ? value.trim() : "";
  if (!/^[1-9]\d{0,19}$/.test(objectId)) throw new Error("itch/invalid-game");
  return objectId;
};

/**
 * Reads the stored key and revalidates it, so a key saved by an earlier GNF
 * build connects without the user pasting anything again.
 */
registerEvent("getItchAccountStatus", async (event) => {
  guard(event);
  return refreshItchAccount();
});

registerEvent("connectItchAccount", async (event, apiKey: string) => {
  guard(event);
  try {
    return await connectItchAccount({ apiKey: String(apiKey ?? "") });
  } catch (error) {
    throw new Error(describeItchActionError(error));
  }
});

registerEvent("disconnectItchAccount", async (event) => {
  guard(event);
  return disconnectItchAccount();
});

registerEvent("getItchLibrary", async (event, refresh?: boolean) => {
  guard(event);
  try {
    return withGames(
      await getItchLibraryEntries({ refresh: refresh === true })
    );
  } catch (error) {
    throw new Error(describeItchActionError(error));
  }
});

/** Imports the itch catalogue through the provider so it lands in the library. */
registerEvent("syncItchLibrary", async (event): Promise<ItchSyncResult> => {
  guard(event);
  try {
    const result = await pluginService.importProvider(
      ITCH_PLUGIN_ID,
      ITCH_PROVIDER_ID
    );
    return {
      imported: result.added + result.updated,
      skipped: result.skipped,
      games: withGames(await getItchLibraryEntries()),
    };
  } catch (error) {
    throw new Error(describeItchActionError(error));
  }
});

const runGameAction = async (
  action: "install" | "update" | "uninstall",
  objectId: string
) => {
  await pluginService.runProviderAction(
    ITCH_PLUGIN_ID,
    ITCH_PROVIDER_ID,
    action,
    objectId
  );
  // Uninstall can run signed out, so fall back to the install records.
  const status = await getItchAccountStatus();
  return withGames(
    status.connected
      ? await getItchLibraryEntries()
      : await getItchInstalledEntries()
  );
};

registerEvent("installItchGame", async (event, objectId: string) => {
  guard(event);
  return runGameAction("install", requireObjectId(objectId));
});

registerEvent("updateItchGame", async (event, objectId: string) => {
  guard(event);
  return runGameAction("update", requireObjectId(objectId));
});

registerEvent("uninstallItchGame", async (event, objectId: string) => {
  guard(event);
  return runGameAction("uninstall", requireObjectId(objectId));
});

/** The one obvious setup action: opens itch's own API-key page. */
export const ITCH_API_KEYS_URL = "https://itch.io/user/settings/api-keys";

/** Kept for the renderer's "where do I get a key" link. */
export const openItchApiKeysPage = async () => ITCH_API_KEYS_URL;
