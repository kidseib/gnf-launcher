import assert from "node:assert/strict";
import test from "node:test";

import {
  decideUpdate,
  getUpdateChannel,
  shouldAllowDowngrade,
  shouldAllowPrerelease,
} from "./update-policy.js";

const decide = (overrides: Partial<Parameters<typeof decideUpdate>[0]> = {}) =>
  decideUpdate({
    currentVersion: "1.0.0-beta.1",
    candidateVersion: "1.0.0-beta.2",
    isPortable: false,
    platform: "win32",
    autoInstallAllowed: true,
    ...overrides,
  });

test("never accepts an official upstream build as an update", () => {
  for (const candidate of ["4.4.2", "4.5.0", "5.0.0", "v1.0.0"]) {
    const decision = decide({ candidateVersion: candidate });
    assert.equal(decision.action, "ignore", candidate);
    assert.equal(decision.reason, "not-a-gnf-version", candidate);
  }
});

test("ignores a GNF candidate that is not newer", () => {
  assert.equal(
    decide({ currentVersion: "1.0.0-beta.1", candidateVersion: "1.0.0-beta.1" })
      .reason,
    "not-newer"
  );
  assert.equal(
    decide({ currentVersion: "1.0.0", candidateVersion: "1.0.0-rc.1" }).reason,
    "not-newer"
  );
});

test("upgrades the legacy mi line to the first GNF beta", () => {
  const decision = decide({
    currentVersion: "4.4.2-mi.19",
    candidateVersion: "1.0.0-beta.1",
    autoInstallAllowed: false,
  });
  assert.equal(decision.action, "prompt");
  assert.equal(decision.reason, "manual-install");

  const auto = decide({
    currentVersion: "4.4.2-mi.19",
    candidateVersion: "1.0.0-beta.1",
  });
  assert.equal(auto.action, "auto-install");
});

test("never goes back from the GNF line to a legacy mi build", () => {
  const decision = decide({
    currentVersion: "1.0.0-beta.1",
    candidateVersion: "4.4.2-mi.20",
  });
  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "not-newer");
});

test("orders GNF releases above their own prereleases", () => {
  assert.equal(
    decide({
      currentVersion: "1.0.0-beta.2",
      candidateVersion: "1.0.0",
      isPortable: false,
      platform: "linux",
      autoInstallAllowed: false,
    }).action,
    "prompt"
  );
  assert.equal(
    decide({ currentVersion: "1.0.0", candidateVersion: "1.0.0-beta.2" })
      .reason,
    "not-newer"
  );
});

test("never self-updates a portable build", () => {
  const decision = decide({
    currentVersion: "4.4.2-mi.19",
    candidateVersion: "1.0.0-beta.1",
    isPortable: true,
  });
  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "portable-build");
});

test("prompts but never auto-installs when the running build is unbranded", () => {
  const decision = decide({
    currentVersion: "4.4.2",
    candidateVersion: "1.0.0-beta.1",
  });
  assert.equal(decision.action, "prompt");
  assert.equal(decision.reason, "unordered-current-version");
});

test("never auto-installs on macOS", () => {
  assert.equal(decide({ platform: "darwin" }).action, "prompt");
});

test("handles a missing candidate", () => {
  const decision = decide({ candidateVersion: null });
  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "no-candidate");
});

test("opens the updater gate only for the legacy-to-GNF bridge", () => {
  assert.equal(shouldAllowDowngrade("4.4.2-mi.19"), true);
  assert.equal(shouldAllowDowngrade("4.4.2"), true);
  assert.equal(shouldAllowDowngrade("1.0.0-beta.1"), false);
  assert.equal(shouldAllowDowngrade("1.0.0"), false);
});

test("keeps prereleases enabled for beta but not for a future stable", () => {
  assert.equal(shouldAllowPrerelease("4.4.2-mi.19"), true);
  assert.equal(shouldAllowPrerelease("1.0.0-beta.1"), true);
  assert.equal(shouldAllowPrerelease("1.0.0"), false);
});

test("uses the electron-updater beta channel until a stable GNF release", () => {
  assert.equal(getUpdateChannel("4.4.2-mi.19"), "beta");
  assert.equal(getUpdateChannel("1.0.0-beta.1"), "beta");
  assert.equal(getUpdateChannel("1.0.0"), "latest");
  assert.equal(getUpdateChannel("4.4.2"), "beta");
});
