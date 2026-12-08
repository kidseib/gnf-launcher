/**
 * The one derivation of Save Sync ownership shared by the Settings dashboard
 * and the per-game panel. Both surfaces render this object rather than
 * composing their own labels from raw config flags.
 */

export type SaveSyncMode = "legacy" | "plugin" | "disabled";

export type SaveSyncManager = "built-in" | "extension" | "none";

export type SaveSyncStatus = "on" | "off" | "paused";

export type SaveSyncExtensionStatus =
  | "active"
  | "installed-enabled"
  | "installed-disabled"
  | "removed"
  | "not-installed"
  | "unknown";

/** Live state of the optional GNF Sync extension, when the caller can read it. */
export interface SaveSyncExtensionInfo {
  installed: boolean;
  enabled: boolean;
  active: boolean;
}

export interface SaveSyncRuntimeFacts {
  mode: SaveSyncMode;
  providerActive: boolean;
  legacyRetired: boolean;
  masterEnabled: boolean;
  engineActive: boolean;
}

export interface SaveSyncState {
  /** The user's master preference, independent of provider availability. */
  masterEnabled: boolean;
  /** True only when a save provider can actually run for this PC. */
  engineActive: boolean;
  mode: SaveSyncMode;
  /** Which manager owns automatic saves, or none when paused. */
  manager: SaveSyncManager;
  builtInActive: boolean;
  extensionActive: boolean;
  /** True once an extension took ownership and was later disabled/removed. */
  legacyRetired: boolean;
  status: SaveSyncStatus;
  extensionStatus: SaveSyncExtensionStatus;
}

const getExtensionStatus = (
  facts: SaveSyncRuntimeFacts,
  extension: SaveSyncExtensionInfo | undefined
): SaveSyncExtensionStatus => {
  if (extension) {
    if (!extension.installed) {
      return facts.legacyRetired ? "removed" : "not-installed";
    }
    if (extension.enabled) {
      return extension.active ? "active" : "installed-enabled";
    }
    return "installed-disabled";
  }
  if (facts.mode === "plugin" && facts.providerActive) return "active";
  if (facts.legacyRetired) return "removed";
  return "unknown";
};

/**
 * Derive every user-facing state from the same facts. In particular, a master
 * switch that is off always means "off" even when the config still contains a
 * retired extension; the two surfaces can no longer disagree about that.
 */
export const deriveSaveSyncState = (
  facts: SaveSyncRuntimeFacts,
  extension?: SaveSyncExtensionInfo
): SaveSyncState => {
  const extensionActive =
    facts.engineActive && facts.mode === "plugin" && facts.providerActive;
  const builtInActive = facts.engineActive && !extensionActive;
  const status: SaveSyncStatus = !facts.masterEnabled
    ? "off"
    : facts.engineActive
      ? "on"
      : "paused";

  return {
    masterEnabled: facts.masterEnabled,
    engineActive: facts.engineActive,
    mode: facts.mode,
    manager: extensionActive
      ? "extension"
      : builtInActive
        ? "built-in"
        : "none",
    builtInActive,
    extensionActive,
    legacyRetired: facts.legacyRetired,
    status,
    extensionStatus: getExtensionStatus(facts, extension),
  };
};

/**
 * User-facing labels derived from the same state. Both Save Sync surfaces use
 * this descriptor so a removed extension cannot be called "installed but off"
 * in one panel and "removed" in another.
 */
export interface SaveSyncStateDescription {
  badge: "On" | "Off" | "Paused";
  manager: string;
  note: string | null;
  tone: "normal" | "muted" | "warning";
}

export const describeSaveSyncState = (
  state: SaveSyncState,
  extensionName?: string | null
): SaveSyncStateDescription => {
  const badge =
    state.status === "on" ? "On" : state.status === "off" ? "Off" : "Paused";
  const extensionLabel = extensionName || "GNF Sync extension";

  let manager = "No active manager";
  if (state.manager === "extension") manager = extensionLabel;
  else if (state.manager === "built-in") manager = "Built-in Save Sync";
  else if (state.extensionStatus === "removed") manager = "Extension removed";
  else if (state.extensionStatus === "installed-disabled") {
    manager = "Extension off";
  } else if (state.extensionStatus === "installed-enabled") {
    manager = "Extension enabled (not active)";
  }

  if (state.status === "off") {
    return { badge, manager, note: null, tone: "normal" };
  }

  if (state.extensionStatus === "active") {
    return { badge, manager, note: null, tone: "normal" };
  }
  if (state.extensionStatus === "installed-disabled") {
    if (state.manager === "built-in") {
      return {
        badge,
        manager,
        note: "The optional GNF Sync extension is installed but off. Built-in Save Sync is running normally; the extension is not required and no per-game choice was changed.",
        tone: "muted",
      };
    }
    return {
      badge,
      manager,
      note: "The optional GNF Sync extension is installed but off. Automatic save sync is paused until it is enabled again; your snapshots and choices are kept, and you can choose Use built-in Save Sync instead.",
      tone: "warning",
    };
  }
  if (state.extensionStatus === "installed-enabled") {
    if (state.manager === "built-in") {
      return {
        badge,
        manager,
        note: "The GNF Sync extension is installed and enabled but is not the active save provider. Built-in Save Sync is running normally; the extension is optional here.",
        tone: "muted",
      };
    }
    return {
      badge,
      manager,
      note: "The GNF Sync extension is installed and enabled but is not currently the active save provider. Save sync stays paused until it is registered or you choose Use built-in Save Sync.",
      tone: "warning",
    };
  }
  if (state.extensionStatus === "removed") {
    return {
      badge,
      manager,
      note: "An extension previously managed this PC's save sync and is no longer installed. Automatic snapshots stay paused so the retired manager cannot silently resume. Reinstall it in Extensions or choose Use built-in Save Sync; your per-game choices and snapshots are kept.",
      tone: "warning",
    };
  }
  return {
    badge,
    manager,
    note: "The built-in engine is enough. The signed GNF Sync extension is optional and uses the same settings and binding records.",
    tone: "muted",
  };
};
