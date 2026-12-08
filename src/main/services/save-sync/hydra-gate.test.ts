import assert from "node:assert/strict";
import test from "node:test";

import { deriveSaveSyncState } from "../../../shared/plugins/save-sync-state.ts";
import { createHydraPauseGate } from "./hydra-gate.ts";

const game = { shop: "steam" as const, objectId: "10" };

test("the actual Hydra gate releases when the master switch is off", async () => {
  const gate = createHydraPauseGate({
    getState: async () =>
      deriveSaveSyncState({
        mode: "plugin",
        providerActive: false,
        legacyRetired: true,
        masterEnabled: false,
        engineActive: false,
      }),
    getGameConfig: async () => ({ enabled: true }),
    isFolderAvailable: async () => true,
  });

  assert.equal(await gate(game), false);
});

test("the actual Hydra gate keeps the retirement guard when master is on", async () => {
  const gate = createHydraPauseGate({
    getState: async () =>
      deriveSaveSyncState({
        mode: "plugin",
        providerActive: false,
        legacyRetired: true,
        masterEnabled: true,
        engineActive: false,
      }),
    getGameConfig: async () => ({ enabled: true }),
    isFolderAvailable: async () => true,
  });

  assert.equal(await gate(game), true);
});

test("the actual Hydra gate releases when the engine owns the game but its folder is gone", async () => {
  const gate = createHydraPauseGate({
    getState: async () =>
      deriveSaveSyncState({
        mode: "legacy",
        providerActive: false,
        legacyRetired: false,
        masterEnabled: true,
        engineActive: true,
      }),
    getGameConfig: async () => ({ enabled: true }),
    isFolderAvailable: async () => false,
  });

  assert.equal(await gate(game), false);
});
