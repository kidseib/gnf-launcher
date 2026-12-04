import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  isPathInside,
  normalizeProviderActionResult,
  resolveProviderLaunchExecutable,
  validateProviderExternalUrl,
} from "./provider-actions.ts";

test("accepts the closed launch and external result surface", () => {
  assert.deepEqual(
    normalizeProviderActionResult(
      { kind: "launch", executablePath: "/games/a/game" },
      "itch"
    ),
    { kind: "launch", executablePath: "/games/a/game" }
  );
  assert.deepEqual(
    normalizeProviderActionResult(
      { kind: "external", url: "https://itch.io/game" },
      "itch"
    ),
    { kind: "external", url: "https://itch.io/game" }
  );
  assert.deepEqual(
    normalizeProviderActionResult({ kind: "uninstalled" }, "itch"),
    {
      kind: "uninstalled",
    }
  );
  assert.deepEqual(
    normalizeProviderActionResult(
      { kind: "message", message: "Open itch" },
      "itch"
    ),
    { kind: "message", message: "Open itch" }
  );
});

test("accepts only relative installed file manifests", () => {
  const installed = normalizeProviderActionResult(
    {
      kind: "installed",
      manifest: {
        files: [{ path: "game/game.exe", sizeBytes: 12 }],
        installFolder: "/games/fixture/game",
        executablePath: "/games/fixture/game/game.exe",
        installedSizeInBytes: 12,
      },
    },
    "custom"
  );
  assert.equal(installed.kind, "installed");
  if (installed.kind !== "installed") return;
  assert.deepEqual(installed.manifest.files, [
    { path: "game/game.exe", sizeBytes: 12, sha256: null },
  ]);

  assert.throws(
    () =>
      normalizeProviderActionResult(
        {
          kind: "installed",
          manifest: { files: [{ path: "../game/game.exe" }] },
        },
        "custom"
      ),
    /file-path/
  );
  assert.deepEqual(
    normalizeProviderActionResult({ kind: "cancelled" }, "custom"),
    { kind: "cancelled" }
  );
  assert.deepEqual(
    normalizeProviderActionResult(
      { kind: "failed", message: "Disk full" },
      "custom"
    ),
    { kind: "failed", message: "Disk full" }
  );
  assert.throws(
    () =>
      normalizeProviderActionResult({ kind: "failed", message: "" }, "custom"),
    /message/
  );
});

test("rejects unknown results and unsafe URLs", () => {
  assert.throws(
    () =>
      normalizeProviderActionResult({ kind: "spawn", command: "sh" }, "itch"),
    /provider-action-invalid:kind/
  );
  assert.throws(
    () =>
      normalizeProviderActionResult(
        { kind: "external", url: "javascript:alert(1)" },
        "itch"
      ),
    /url-protocol/
  );
  assert.throws(
    () =>
      normalizeProviderActionResult(
        { kind: "external", url: "https://user:pass@example.com" },
        "itch"
      ),
    /url-credentials/
  );
  assert.throws(
    () =>
      normalizeProviderActionResult(
        { kind: "external", url: "steam://run/1" },
        "itch"
      ),
    /url-protocol/
  );
  assert.equal(
    validateProviderExternalUrl("steam://run/1", "steam").protocol,
    "steam:"
  );
});

test("launch paths stay inside the installed game folder", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-action-paths-"));
  const install = path.join(root, "game");
  const other = path.join(root, "other");
  await fsp.mkdir(path.join(install, "bin"), { recursive: true });
  await fsp.mkdir(other, { recursive: true });
  const executable = path.join(install, "bin", "game");
  const outside = path.join(other, "game");
  await fsp.writeFile(executable, "#!/bin/sh\n");
  await fsp.writeFile(outside, "#!/bin/sh\n");

  try {
    assert.equal(
      resolveProviderLaunchExecutable(
        { installFolder: install, storedExecutablePath: executable },
        executable
      ),
      fs.realpathSync.native(executable)
    );
    assert.equal(isPathInside(outside, install), false);
    assert.throws(
      () =>
        resolveProviderLaunchExecutable(
          { installFolder: install, storedExecutablePath: executable },
          outside
        ),
      /executable-outside-install/
    );
    assert.throws(
      () =>
        resolveProviderLaunchExecutable(
          { storedExecutablePath: executable },
          outside
        ),
      /executable-not-owned/
    );
    assert.throws(
      () =>
        resolveProviderLaunchExecutable(
          { installFolder: install },
          path.join(install, "missing")
        ),
      /executable-missing/
    );
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});
