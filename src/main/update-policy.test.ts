import assert from "node:assert/strict";
import test from "node:test";

import {
  compareForkVersions,
  decideUpdate,
  isForkVersion,
  parseForkVersion,
} from "./update-policy.js";

test("recognises only fork-suffixed versions", () => {
  assert.equal(isForkVersion("4.4.2-mi.1"), true);
  assert.equal(isForkVersion("4.4.2-mi.12"), true);
  assert.equal(isForkVersion("4.4.2"), false);
  assert.equal(isForkVersion("4.4.2-mi"), false);
  assert.equal(isForkVersion("4.4.2-mi.1-beta"), false);
  assert.equal(isForkVersion("v4.4.2-mi.1"), false);
  assert.equal(isForkVersion(""), false);
});

test("parses version parts", () => {
  assert.deepEqual(parseForkVersion("4.4.2-mi.3"), {
    major: 4,
    minor: 4,
    patch: 2,
    revision: 3,
  });
  assert.equal(parseForkVersion("4.4.2"), null);
});

test("orders fork versions by upstream base before our revision", () => {
  assert.ok(compareForkVersions("4.4.1-mi.9", "4.4.2-mi.1") < 0);
  assert.ok(compareForkVersions("4.4.2-mi.2", "4.4.2-mi.1") > 0);
  assert.equal(compareForkVersions("4.4.2-mi.1", "4.4.2-mi.1"), 0);
});

test("never accepts an official upstream build as an update", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.1",
    candidateVersion: "4.5.0",
    isPortable: false,
    platform: "win32",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "not-a-fork-version");
});

test("ignores a candidate that is not newer", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.2",
    candidateVersion: "4.4.2-mi.2",
    isPortable: false,
    platform: "win32",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "not-newer");
});

test("never self-updates a portable build", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.1",
    candidateVersion: "4.4.2-mi.2",
    isPortable: true,
    platform: "win32",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "portable-build");
});

test("auto-installs on Windows when allowed", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.1",
    candidateVersion: "4.4.2-mi.2",
    isPortable: false,
    platform: "win32",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "auto-install");
});

test("only prompts on Linux without the auto-install preference", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.1",
    candidateVersion: "4.4.2-mi.2",
    isPortable: false,
    platform: "linux",
    autoInstallAllowed: false,
  });

  assert.equal(decision.action, "prompt");
  assert.equal(decision.reason, "manual-install");
});

test("prompts but never auto-installs when the running build is unbranded", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2",
    candidateVersion: "4.4.2-mi.1",
    isPortable: false,
    platform: "win32",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "prompt");
  assert.equal(decision.reason, "unordered-current-version");
});

test("never auto-installs on macOS", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.1",
    candidateVersion: "4.4.2-mi.2",
    isPortable: false,
    platform: "darwin",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "prompt");
});

test("handles a missing candidate", () => {
  const decision = decideUpdate({
    currentVersion: "4.4.2-mi.1",
    candidateVersion: null,
    isPortable: false,
    platform: "win32",
    autoInstallAllowed: true,
  });

  assert.equal(decision.action, "ignore");
  assert.equal(decision.reason, "no-candidate");
});
