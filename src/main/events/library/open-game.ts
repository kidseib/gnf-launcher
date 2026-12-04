import { pluginService } from "@main/services/plugins/plugin-service";
import { registerEvent } from "../register-event";
import { GameShop } from "@types";
import { launchGame } from "@main/helpers";
import {
  parseEpicLaunchOptions,
  parseEpicManagedObjectId,
} from "../epic/managed-ipc-contract";
import { assertTrustedEpicSender } from "../epic/assert-trusted-sender";
import { ITCH_PLUGIN_ID } from "../../../shared/plugins/itch.js";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

const STORE_ACTIONS = ["launch", "install", "uninstall"] as const;

const openGame = async (
  event: Electron.IpcMainInvokeEvent,
  shop: GameShop,
  objectId: string,
  executablePath: string,
  launchOptions?: string | null,
  epicOptions?: unknown
) => {
  if (shop === "epic" || epicOptions !== undefined) {
    assertTrustedEpicSender(event, true);
    if (shop !== "epic") throw new Error("epic-launch-invalid-store");
    objectId = parseEpicManagedObjectId(objectId);
  }
  if (shop === "itch") {
    // Disabling the provider plugin stops its integration, so Play must not
    // silently take the native path the user turned off. Uninstalling it still
    // hands the store back to the native path.
    if (
      (await pluginService.getProviderShopOwnership("itch")) ===
      "plugin-disabled"
    ) {
      throw new Error("plugin/provider-disabled");
    }

    const action = executablePath ? "launch" : "install";
    const provider = await pluginService.findActiveProviderForShop(
      "itch",
      action,
      ITCH_PLUGIN_ID
    );
    if (provider) {
      try {
        const result = await pluginService.runProviderAction(
          provider.plugin.manifest.id,
          provider.provider.id,
          action,
          objectId
        );
        if (result.kind === "launch" || result.kind === "external") return;
      } catch {
        // A broken or disabled provider must never make an installed game
        // unlaunchable. Fall back to Hydra's native itch path.
      }
    }
  }

  await launchGame({
    shop,
    objectId,
    executablePath,
    launchOptions,
    ...parseEpicLaunchOptions(epicOptions),
  });
};

registerEvent(
  "runStoreProviderAction",
  async (
    event: Electron.IpcMainInvokeEvent,
    shop: unknown,
    objectId: unknown,
    action: unknown
  ) => {
    assertTrustedRendererSender(event, {
      errorMessage: "provider-action-ipc-untrusted",
    });
    if (shop !== "itch") {
      throw new Error("plugin/provider-action-shop-unsupported");
    }
    if (
      typeof objectId !== "string" ||
      objectId.length === 0 ||
      objectId.length > 500 ||
      !STORE_ACTIONS.includes(action as (typeof STORE_ACTIONS)[number])
    ) {
      throw new Error("plugin/provider-action-invalid-request");
    }

    if (
      (await pluginService.getProviderShopOwnership("itch")) ===
      "plugin-disabled"
    ) {
      throw new Error("plugin/provider-disabled");
    }

    const provider = await pluginService.findActiveProviderForShop(
      "itch",
      action as (typeof STORE_ACTIONS)[number],
      ITCH_PLUGIN_ID
    );
    if (!provider) throw new Error("plugin/provider-action-unavailable");

    return pluginService.runProviderAction(
      provider.plugin.manifest.id,
      provider.provider.id,
      action as (typeof STORE_ACTIONS)[number],
      objectId
    );
  }
);

registerEvent("openGame", openGame);
