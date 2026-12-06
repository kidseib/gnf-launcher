import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  cleanupNewPortableExtractions,
  listPortableExtractions,
  snapshotPortableExtractions,
} from "./portable-temp-cleanup.mjs";

const makeExtraction = (root, name, withLauncher = true) => {
  const directory = path.join(root, name);
  fs.mkdirSync(directory, { recursive: true });
  if (withLauncher) {
    fs.writeFileSync(path.join(directory, "GNF Launcher.exe"), "fixture");
  }
  return directory;
};

test("only launcher-bearing extraction directories are listed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gnf-portable-list-"));
  try {
    const launcher = makeExtraction(root, "3Nfixturelauncher");
    makeExtraction(root, "3Nfixtureempty", false);
    makeExtraction(root, "not-an-extraction");
    assert.deepEqual(listPortableExtractions(root), [path.basename(launcher)]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("cleanup preserves pre-existing extractions and removes new ones", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gnf-portable-clean-"));
  try {
    const existing = makeExtraction(root, "3Npreexisting");
    const snapshot = snapshotPortableExtractions(root);
    const created = makeExtraction(root, "3Ncreatedbytest");
    const result = await cleanupNewPortableExtractions(snapshot, {
      root,
      retries: 2,
      delayMs: 1,
    });

    assert.deepEqual(result.removed, [path.basename(created)]);
    assert.equal(fs.existsSync(created), false);
    assert.equal(fs.existsSync(existing), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
