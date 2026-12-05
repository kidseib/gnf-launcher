import { pluginService } from "@main/services/plugins/plugin-service";
import { registerEvent } from "../register-event";
import { GameShop } from "@types";
import { launchGame } from "@main/helpers";
import {
  parseEpicLaunchOptions,
  parseEpicManagedObjectId,
} from "../epic/managed-ipc-contract";
import { assertTrustedEpicSender } from "../epic/assert-trusted-sender";
import {
  ITCH_PLUGIN_ID,
  ITCH_PROVIDER_ID,
} from "../../../shared/plugins/itch.js";
import {
  GOG_PROVIDER_ID,
  gogProductIdFromLibraryKey,
} from "../../../shared/plugins/gog.js";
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
    assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  }

  // Only the itch provider declares launch/install actions in this release, so
  // disabling it stops Play for its store instead of silently taking the native
  // path the user turned off. Uninstalling it still hands the store back to the
  // native path. User-added custom games keep their own launch path.
  if (
    shop === "itch" &&
    (await pluginService.getProviderShopOwnership(shop)) === "plugin-disabled"
  ) {
    throw new Error("plugin/provider-disabled");
  }

  if (shop === "itch") {
    const action = executablePath ? "launch" : "install";
    const mode = await pluginService.getManagedIntegration(
      ITCH_PLUGIN_ID,
      ITCH_PROVIDER_ID
    );
    if (mode === "plugin") {
      try {
        const result = await pluginService.runProviderAction(
          ITCH_PLUGIN_ID,
          ITCH_PROVIDER_ID,
          action,
          objectId
        );
        if (result.kind === "launch" || result.kind === "external") return;
      } catch {
        // Launch an existing executable through the regular library path.
      }
    }
  }

  // A custom-shop provider that declares install can own the Play button for a
  // game it has not installed yet (GOG today), instead of failing a launch.
  if (shop === "custom" && !executablePath) {
    const target = await pluginService.findProviderForGame("custom", objectId);
    if (target?.actions.includes("install")) {
      // Play is a first-install path too: it must use the provider's managed
      // folder, never the generic provider default in the user's Downloads.
      const productId =
        target.providerId === GOG_PROVIDER_ID
          ? gogProductIdFromLibraryKey(objectId)
          : null;
      const destination = productId
        ? (await import("@main/services/gog")).getGogInstallDestination(
            productId
          )
        : undefined;
      await pluginService.runProviderAction(
        target.pluginId,
        target.providerId,
        "install",
        objectId,
        destination ? { destination } : {}
      );
      return;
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

    return pluginService.runProviderAction(
      ITCH_PLUGIN_ID,
      ITCH_PROVIDER_ID,
      action as (typeof STORE_ACTIONS)[number],
      objectId
    );
  }
);

registerEvent("openGame", openGame);
