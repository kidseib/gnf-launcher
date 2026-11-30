import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  PROFILE_MARKER_FILE,
  ensureWritableDirectory,
  getSkippedProfileEntries,
  hasHydraDatabase,
  markProfileAdopted,
  readProfileMarker,
  selectProfileRoot,
} from "./profile-migration.js";

const withTempDir = (run: (directory: string) => void) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "hydra-mi-profile-"));
  try {
    run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
};

const makeProfile = (directory: string) => {
  fs.mkdirSync(directory, { recursive: true });
  fs.mkdirSync(path.join(directory, "hydra-db"), { recursive: true });
  fs.writeFileSync(path.join(directory, "hydra-db", "CURRENT"), "ok");
};

test("detects a Hydra profile by its database folder", () => {
  withTempDir((root) => {
    const profile = path.join(root, "profile");
    assert.equal(hasHydraDatabase(profile), false);
    makeProfile(profile);
    assert.equal(hasHydraDatabase(profile), true);
  });
});

test("adopts an existing upstream profile in place instead of copying it", () => {
  withTempDir((root) => {
    const legacy = path.join(root, "hydralauncher");
    makeProfile(legacy);

    const selection = selectProfileRoot({
      appDataPath: root,
      brandFolderName: "HydraMoreIntegrations",
      legacyFolderNames: ["hydralauncher", "Hydra"],
    });

    assert.equal(selection.source, "adopted-legacy-profile");
    assert.equal(selection.path, legacy);
    assert.equal(selection.adoptedFrom, legacy);
  });
});

test("prefers an existing fork profile over the legacy one", () => {
  withTempDir((root) => {
    const brand = path.join(root, "HydraMoreIntegrations");
    makeProfile(brand);
    makeProfile(path.join(root, "hydralauncher"));

    const selection = selectProfileRoot({
      appDataPath: root,
      brandFolderName: "HydraMoreIntegrations",
      legacyFolderNames: ["hydralauncher"],
    });

    assert.equal(selection.source, "existing-fork-profile");
    assert.equal(selection.path, brand);
  });
});

test("separate mode starts a fresh profile and never adopts", () => {
  withTempDir((root) => {
    makeProfile(path.join(root, "hydralauncher"));

    const selection = selectProfileRoot({
      appDataPath: root,
      brandFolderName: "HydraMoreIntegrations",
      legacyFolderNames: ["hydralauncher"],
      separateProfileMode: true,
    });

    assert.equal(selection.source, "fresh-profile");
    assert.equal(selection.path, path.join(root, "HydraMoreIntegrations"));
  });
});

test("portable and explicit locations win over app data", () => {
  withTempDir((root) => {
    const portable = path.join(root, "portable");
    const explicit = path.join(root, "explicit");

    const portableSelection = selectProfileRoot({
      appDataPath: root,
      portableRoot: portable,
      brandFolderName: "HydraMoreIntegrations",
      legacyFolderNames: [],
    });
    assert.equal(portableSelection.source, "portable");
    assert.equal(portableSelection.path, portable);

    const explicitSelection = selectProfileRoot({
      appDataPath: root,
      portableRoot: portable,
      profileDirOverride: explicit,
      brandFolderName: "HydraMoreIntegrations",
      legacyFolderNames: [],
    });
    assert.equal(explicitSelection.source, "explicit-override");
    assert.equal(explicitSelection.path, explicit);
  });
});

test("creating a writable directory succeeds and probes the filesystem", () => {
  withTempDir((root) => {
    const target = path.join(root, "nested", "profile");
    const result = ensureWritableDirectory(target);
    assert.equal(result.ok, true);
    assert.equal(result.path, target);
    assert.equal(fs.readdirSync(target).length, 0);
  });
});

test("an unusable directory reports a failure instead of throwing", () => {
  withTempDir((root) => {
    const filePath = path.join(root, "not-a-directory");
    fs.writeFileSync(filePath, "x");

    const result = ensureWritableDirectory(path.join(filePath, "child"));
    assert.equal(result.ok, false);
    assert.ok(result.error);
  });
});

test("adoption marker round-trips and is written without user data", () => {
  withTempDir((root) => {
    assert.equal(readProfileMarker(root), null);

    assert.equal(markProfileAdopted(root, "gg.hydra.moreintegrations"), true);

    const marker = readProfileMarker(root);
    assert.equal(marker?.adoptedBy, "gg.hydra.moreintegrations");
    assert.equal(marker?.markerVersion, 1);
    assert.ok(fs.existsSync(path.join(root, PROFILE_MARKER_FILE)));

    const raw = fs.readFileSync(path.join(root, PROFILE_MARKER_FILE), "utf8");
    assert.equal(raw.includes("token"), false);
    assert.equal(raw.includes("password"), false);
  });
});

test("documents which profile entries are never auto-copied", () => {
  const skipped = getSkippedProfileEntries();
  assert.ok(skipped.includes("Backups"));
  assert.ok(skipped.includes("Screenshots"));
});
