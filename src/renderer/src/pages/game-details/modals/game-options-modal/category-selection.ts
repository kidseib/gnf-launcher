import type { CloudSaveAccessAction } from "@shared";
import type { LibraryGame } from "@types";

import type { GameSettingsCategoryId } from "./types";

export interface GameSettingsCategoryAvailability {
  cloudSaveAccessAction: CloudSaveAccessAction;
  showCloudSaveV2Settings: boolean;
  showLegacyCloudSaveSettings: boolean;
  showEpicCloudSettings: boolean;
  showDownloadSettings: boolean;
  /** False when the release was built without Save Sync. */
  saveSyncAvailable?: boolean;
}

const epicCloudBridgeMethods = [
  "getEpicCloudSaveState",
  "setEpicCloudSaveSettings",
  "syncEpicCloudSaves",
  "resolveEpicCloudSaveConflict",
  "onEpicCloudSaveStateChanged",
  "onEpicConnectionChanged",
] as const;

export const isEpicCloudSettingsAvailable = (
  game: LibraryGame | null,
  bridge: Partial<Record<(typeof epicCloudBridgeMethods)[number], unknown>>
): boolean =>
  game?.shop === "epic" &&
  !game.isDeleted &&
  game.hasActiveEpicImport === true &&
  !!game.epicInstallation &&
  epicCloudBridgeMethods.every(
    (method) => typeof bridge[method] === "function"
  );

export const getCloudGameSettingsCategories = (
  availability: GameSettingsCategoryAvailability,
  legacyPurpose: "active" | "archive"
): GameSettingsCategoryId[] => {
  const categories: GameSettingsCategoryId[] = [];
  // Paid Hydra Cloud is no longer a game settings destination. Games always
  // get the free Save Sync category instead. Existing legacy save archives are
  // still reachable for signed-in users so no purchased data is lost.
  if (availability.showEpicCloudSettings) {
    categories.push("epic_cloud");
  }
  if (
    availability.showLegacyCloudSaveSettings &&
    legacyPurpose === "archive" &&
    availability.cloudSaveAccessAction !== "sign-in"
  ) {
    categories.push("hydra_cloud_legacy");
  }
  return categories;
};

export interface GameSettingsCategoryInitializationState {
  visible: boolean;
  initialCategory: GameSettingsCategoryId | undefined;
}

export const shouldInitializeGameSettingsCategory = (
  previousState: GameSettingsCategoryInitializationState,
  currentState: GameSettingsCategoryInitializationState
): boolean =>
  currentState.visible &&
  (!previousState.visible ||
    previousState.initialCategory !== currentState.initialCategory);

export const getAvailableGameSettingsCategory = (
  category: GameSettingsCategoryId,
  availability: GameSettingsCategoryAvailability
): GameSettingsCategoryId => {
  if (category === "hydra_cloud") {
    return availability.saveSyncAvailable === false ? "general" : "save_sync";
  }

  if (category === "save_sync" && availability.saveSyncAvailable === false) {
    return "general";
  }

  if (
    category === "hydra_cloud_legacy" &&
    (!availability.showLegacyCloudSaveSettings ||
      availability.cloudSaveAccessAction === "sign-in")
  ) {
    return "general";
  }

  if (category === "downloads" && !availability.showDownloadSettings) {
    return "general";
  }

  if (category === "epic_cloud" && !availability.showEpicCloudSettings) {
    return "general";
  }

  return category;
};
