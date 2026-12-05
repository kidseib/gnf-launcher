import assert from "node:assert/strict";
import { test } from "node:test";
import { isHydraServicesEnabled } from "./hydra-services-policy.ts";

test("Hydra Services is enabled by default", () => {
  assert.equal(isHydraServicesEnabled(null), true);
  assert.equal(isHydraServicesEnabled({}), true);
  assert.equal(isHydraServicesEnabled({ hydraServicesEnabled: true }), true);
});

test("Hydra Services is disabled only by an explicit false preference", () => {
  assert.equal(isHydraServicesEnabled({ hydraServicesEnabled: false }), false);
});
