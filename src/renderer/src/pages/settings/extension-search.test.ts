import assert from "node:assert/strict";
import test from "node:test";

import { matchesExtensionSearch } from "./extension-search.js";

// The real GNF Sync index entry (gnf-extensions index-beta.7.json).
const GNF_SYNC = {
  id: "gg.gamesnotfound.sync",
  name: "GNF Sync",
  description:
    "Account-optional save snapshots in a folder you already sync. Pulls before launch, backs up after exit and never replaces a save without a safety snapshot.",
  author: "GNF Launcher",
  permissions: ["saves:manage", "saves:hooks", "ui:settings-panel"],
};

const RECOMP = {
  id: "gg.gamesnotfound.recomplauncher",
  name: "RecompLauncher",
  description:
    "Browse the public PC recompilation catalogue, install or update releases from GitHub and launch them from GNF.",
  permissions: ["library:import:custom", "provider:launch:custom"],
  providers: [
    { name: "RecompLauncher", shop: "custom", actions: ["launch", "install"] },
  ],
};

test('"save", "backup" and "sync" all find GNF Sync', () => {
  for (const query of ["save", "saves", "backup", "sync", "snapshot"]) {
    assert.equal(matchesExtensionSearch(query, GNF_SYNC), true, query);
  }
});

test("save-shaped queries still find an extension that only declares a save provider", () => {
  const minimal = {
    id: "org.example.cloudbackup",
    name: "Cloud Backup",
    permissions: ["saves:manage"] as const,
    hasSaveProvider: true,
  };
  assert.equal(matchesExtensionSearch("backup", minimal), true);
  assert.equal(matchesExtensionSearch("sync", minimal), true);
  // Without the save provider only the word "backup" itself is present, so
  // "save" or "sync" does not match it.
  const withoutSaveProvider = {
    id: "org.example.cloudbackup",
    name: "Cloud Backup",
    permissions: ["saves:manage"] as const,
  };
  assert.equal(matchesExtensionSearch("backup", withoutSaveProvider), true);
  assert.equal(matchesExtensionSearch("sync", withoutSaveProvider), true);
  assert.equal(
    matchesExtensionSearch("save", {
      id: "org.example.filetools",
      name: "File tools",
    }),
    false
  );
});

test("an empty query shows everything", () => {
  assert.equal(matchesExtensionSearch("", GNF_SYNC), true);
  assert.equal(matchesExtensionSearch("   ", RECOMP), true);
});

test("every typed word must match, so extra words narrow the list", () => {
  assert.equal(matchesExtensionSearch("gnf sync", GNF_SYNC), true);
  assert.equal(matchesExtensionSearch("save gnf", GNF_SYNC), true);
  assert.equal(matchesExtensionSearch("save recomp", GNF_SYNC), false);
});

test("provider metadata is searchable by store and capability", () => {
  assert.equal(matchesExtensionSearch("recomp", RECOMP), true);
  assert.equal(matchesExtensionSearch("catalogue", RECOMP), true);
  assert.equal(matchesExtensionSearch("launch", RECOMP), true);
  assert.equal(matchesExtensionSearch("steam", RECOMP), false);
});

test("save words do not drag in unrelated extensions", () => {
  assert.equal(matchesExtensionSearch("save", RECOMP), false);
  assert.equal(matchesExtensionSearch("backup", RECOMP), false);
});
