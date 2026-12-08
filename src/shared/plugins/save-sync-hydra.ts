import type { GameShop } from "../../types/game.types.js";
import type { SaveSyncState } from "./save-sync-state.js";

/**
 * Why Hydra Cloud automatic sync is or is not paused for one game. The real
 * gate and the text shown in both Save Sync surfaces both use this result, so a
 * master switch that is off cannot leave Hydra paused while the UI says it can
 * resume.
 */
export type HydraAutomaticSyncDecision =
  | "active"
  | "paused-by-save-sync"
  | "paused-extension-retired"
  | "active-folder-unavailable";

export const resolveHydraAutomaticSync = (
  state: SaveSyncState,
  gameEnabled: boolean,
  folderAvailable: boolean
): HydraAutomaticSyncDecision => {
  if (!state.masterEnabled) return "active";
  if (!gameEnabled) return "active";
  if (state.status === "on") {
    return folderAvailable
      ? "paused-by-save-sync"
      : "active-folder-unavailable";
  }
  // The extension retired built-in ownership and is not currently running.
  // Keep Hydra paused instead of silently handing the game back to it.
  if (state.legacyRetired && !state.extensionActive) {
    return "paused-extension-retired";
  }
  return "active";
};

export const isHydraAutomaticSyncPaused = (
  decision: HydraAutomaticSyncDecision
): boolean =>
  decision === "paused-by-save-sync" || decision === "paused-extension-retired";

const STEAM_OR_EPIC_NOTE =
  " Your Steam or Epic client may still sync it; keep only one automatic save system enabled there.";

/**
 * The exact ownership sentence for one game. It is derived from the same
 * decision as `shouldKeepHydraAutomaticSyncPaused`; do not hand-write a
 * second version in either renderer.
 */
export const getHydraAutomaticSyncWarning = (
  state: SaveSyncState,
  decision: HydraAutomaticSyncDecision,
  gameEnabled: boolean,
  shop: GameShop
): string | null => {
  const clientNote =
    shop === "steam" || shop === "epic" ? STEAM_OR_EPIC_NOTE : "";

  if (decision === "paused-by-save-sync") {
    return `Hydra Cloud automatic sync is paused for this game while GNF Sync is on. Manual Hydra Cloud actions stay available.${clientNote}`;
  }
  if (decision === "paused-extension-retired") {
    const extensionReason =
      state.extensionStatus === "removed"
        ? "removed"
        : state.extensionStatus === "installed-enabled"
          ? "enabled but not active"
          : state.extensionStatus === "installed-disabled"
            ? "disabled"
            : "not active";
    return `GNF Sync is retired here because its extension is ${extensionReason}. Automatic Hydra Cloud sync stays paused so nothing silently overwrites your saves. Re-enable the GNF Sync extension to resume, or choose Use built-in Save Sync in Settings.`;
  }
  if (decision === "active-folder-unavailable") {
    return "GNF Sync is on, but its folder is unavailable. Hydra Cloud automatic sync can resume until the folder is reconnected; restore from a snapshot when it is back.";
  }

  if (!state.masterEnabled) {
    return "Save Sync is off for this PC, so Hydra Cloud automatic sync can resume for this game. The game's local saves and per-game choices are untouched.";
  }
  if (gameEnabled && !state.engineActive) {
    return "No Save Sync manager is active for this PC, so Hydra Cloud automatic sync can resume for this game.";
  }
  if (shop === "steam" || shop === "epic") {
    return `Your Steam or Epic client may also sync this game. Keep only one save system enabled for it.`;
  }
  return null;
};
