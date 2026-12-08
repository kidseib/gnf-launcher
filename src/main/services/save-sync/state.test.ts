import assert from "node:assert/strict";
import test from "node:test";

import {
  deriveSaveSyncState,
  describeSaveSyncState,
  type SaveSyncRuntimeFacts,
} from "../../../shared/plugins/save-sync-state.ts";
import {
  getHydraAutomaticSyncWarning,
  isHydraAutomaticSyncPaused,
  resolveHydraAutomaticSync,
} from "../../../shared/plugins/save-sync-hydra.ts";

const baseFacts: SaveSyncRuntimeFacts = {
  mode: "legacy",
  providerActive: false,
  legacyRetired: false,
  masterEnabled: true,
  engineActive: true,
};

test("master-off ownership text agrees with the Hydra pause decision", () => {
  const state = deriveSaveSyncState({
    ...baseFacts,
    masterEnabled: false,
    engineActive: false,
  });
  const decision = resolveHydraAutomaticSync(state, true, true);
  const warning = getHydraAutomaticSyncWarning(state, decision, true, "steam");

  assert.equal(state.status, "off");
  assert.equal(decision, "active");
  assert.equal(isHydraAutomaticSyncPaused(decision), false);
  assert.match(warning ?? "", /Hydra Cloud automatic sync can resume/);
  assert.doesNotMatch(warning ?? "", /paused/i);
});

test("a disabled extension with built-in active is on, not paused", () => {
  const state = deriveSaveSyncState(baseFacts, {
    installed: true,
    enabled: false,
    active: false,
  });
  const decision = resolveHydraAutomaticSync(state, true, true);

  assert.equal(state.status, "on");
  assert.equal(state.manager, "built-in");
  assert.equal(state.builtInActive, true);
  assert.equal(state.extensionActive, false);
  assert.equal(state.extensionStatus, "installed-disabled");
  assert.equal(decision, "paused-by-save-sync");
});

test("an active extension is the owner and an enabled-but-unregistered one is not", () => {
  const active = deriveSaveSyncState(
    { ...baseFacts, mode: "plugin", providerActive: true },
    { installed: true, enabled: true, active: true }
  );
  assert.equal(active.status, "on");
  assert.equal(active.manager, "extension");
  assert.equal(active.extensionStatus, "active");

  const waiting = deriveSaveSyncState(
    { ...baseFacts, legacyRetired: true, engineActive: false },
    { installed: true, enabled: true, active: false }
  );
  assert.equal(waiting.status, "paused");
  assert.equal(waiting.manager, "none");
  assert.equal(waiting.extensionStatus, "installed-enabled");
});

test("a retired, disabled extension pauses Hydra on the same decision as the text", () => {
  const state = deriveSaveSyncState(
    {
      ...baseFacts,
      mode: "plugin",
      providerActive: false,
      legacyRetired: true,
      engineActive: false,
    },
    { installed: true, enabled: false, active: false }
  );
  const decision = resolveHydraAutomaticSync(state, true, true);
  const warning = getHydraAutomaticSyncWarning(state, decision, true, "epic");

  assert.equal(state.status, "paused");
  assert.equal(state.manager, "none");
  assert.equal(state.extensionStatus, "installed-disabled");
  assert.equal(decision, "paused-extension-retired");
  assert.equal(isHydraAutomaticSyncPaused(decision), true);
  assert.match(warning ?? "", /stays paused/);
});

test("removed extension state is distinct from never installed", () => {
  const removed = deriveSaveSyncState(
    {
      ...baseFacts,
      mode: "plugin",
      legacyRetired: true,
      engineActive: false,
    },
    { installed: false, enabled: false, active: false }
  );
  const neverInstalled = deriveSaveSyncState(baseFacts, {
    installed: false,
    enabled: false,
    active: false,
  });

  assert.equal(removed.extensionStatus, "removed");
  assert.equal(removed.status, "paused");
  assert.equal(neverInstalled.extensionStatus, "not-installed");
  assert.equal(neverInstalled.status, "on");
});

test("the shared descriptor distinguishes a removed extension from a disabled one", () => {
  const disabled = describeSaveSyncState(
    deriveSaveSyncState(baseFacts, {
      installed: true,
      enabled: false,
      active: false,
    })
  );
  const removed = describeSaveSyncState(
    deriveSaveSyncState(
      {
        ...baseFacts,
        mode: "plugin",
        legacyRetired: true,
        engineActive: false,
      },
      { installed: false, enabled: false, active: false }
    )
  );

  assert.equal(disabled.badge, "On");
  assert.equal(disabled.manager, "Built-in Save Sync");
  assert.equal(disabled.tone, "muted");
  assert.match(disabled.note ?? "", /installed but off/);
  assert.match(disabled.note ?? "", /running normally/);

  assert.equal(removed.badge, "Paused");
  assert.equal(removed.manager, "Extension removed");
  assert.equal(removed.tone, "warning");
  assert.match(removed.note ?? "", /no longer installed/);
  assert.doesNotMatch(removed.note ?? "", /installed but off/);

  const enabledButInactive = describeSaveSyncState(
    deriveSaveSyncState(baseFacts, {
      installed: true,
      enabled: true,
      active: false,
    })
  );
  assert.equal(enabledButInactive.badge, "On");
  assert.equal(enabledButInactive.manager, "Built-in Save Sync");
  assert.equal(enabledButInactive.tone, "muted");
  assert.match(enabledButInactive.note ?? "", /Built-in Save Sync is running/);
  assert.doesNotMatch(enabledButInactive.note ?? "", /stays paused/);
});
