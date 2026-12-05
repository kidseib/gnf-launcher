import { HYDRA_SERVICES, HydraServicesDisabledError } from "@shared";
import { db, levelKeys } from "@main/level";
import type { UserPreferences } from "@types";
import { logger } from "./logger";
import { isHydraServicesEnabled } from "./hydra-services-policy";

export { HYDRA_SERVICES };

export class HydraServices {
  static async isEnabled() {
    const preferences = await db
      .get<string, UserPreferences | null>(levelKeys.userPreferences, {
        valueEncoding: "json",
      })
      .catch((error) => {
        logger.warn("Failed to read Hydra Services preference", error);
        return null;
      });

    return isHydraServicesEnabled(preferences);
  }

  static async assertEnabled(domain?: string) {
    if (await this.isEnabled()) return;
    throw new HydraServicesDisabledError(domain);
  }

  static async applyPreference(enabled: boolean) {
    if (enabled) {
      const { HydraApi } = await import("./hydra-api");
      if (HydraApi.isLoggedIn()) {
        const { SSEClient } = await import("./sse");
        SSEClient.connect();
      }
      return;
    }

    const [{ SSEClient }, { WindowManager }, { FriendsSnapshotCache }] =
      await Promise.all([
        import("./sse"),
        import("./window-manager"),
        import("./friends-snapshot"),
      ]);

    SSEClient.close();
    FriendsSnapshotCache.clear();
    WindowManager.closeFriendsWindow();
    WindowManager.closeChatWindow();
  }
}
