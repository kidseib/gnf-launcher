import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  RECOMPLAUNCHER_RECORD_FILE,
  buildRecompLauncherAppStatus,
  describeRecompLauncherInstallError,
  findRecompLauncherExternalInstall,
  installRecompLauncherApp,
  readRecompLauncherInstallRecord,
  removeRecompLauncherInstall,
  type RecompLauncherInstallIo,
} from "./recomplauncher-app.ts";
import {
  compareRecompLauncherVersions,
  parseRecompLauncherReleases,
  pickLatestRecompLauncherRelease,
  selectRecompLauncherAsset,
  type RecompLauncherRelease,
} from "./recomplauncher-release.ts";

/** The shape GitHub returns for elripalda/RecompLauncher v0.95.0-beta.1. */
const releaseFixture = [
  {
    tag_name: "v0.95.0-beta.1",
    name: "RecompLauncher 0.95 Beta 1",
    draft: false,
    prerelease: true,
    published_at: "2026-12-03T22:59:07Z",
    html_url:
      "https://github.com/elripalda/RecompLauncher/releases/tag/v0.95.0-beta.1",
    assets: [
      {
        name: "RecompLauncher-0.95.0-beta.1-source.zip",
        browser_download_url: "https://example.invalid/source.zip",
        size: 11880182,
        digest:
          "sha256:29722662ac03536a16aa1169cd160e9df2a4d17e64bc6798cd64dac94761ba89",
      },
      {
        name: "RecompLauncher_0.95.0-beta.1_amd64.AppImage",
        browser_download_url: "https://example.invalid/appimage",
        size: 94202360,
        digest:
          "sha256:cbeb4a4c85f0b6d1b0a86597783bdaea22d3c8cd16859c74f9069642e47051eb",
      },
      {
        name: "RecompLauncher_0.95.0-beta.1_x64-setup.exe",
        browser_download_url: "https://example.invalid/setup.exe",
        size: 15085936,
        digest:
          "sha256:8f992010b74f2e90de9d33169570a39c1f969cd5efe0574f1fc6afb733ae0fea",
      },
    ],
  },
  {
    tag_name: "v0.90.0-beta.70",
    name: "RecompLauncher 0.90 Beta 70",
    draft: false,
    prerelease: true,
    published_at: "2026-11-28T13:50:02Z",
    html_url:
      "https://github.com/elripalda/RecompLauncher/releases/tag/v0.90.0-beta.70",
    assets: [
      {
        name: "RecompLauncher_0.90.0-beta.70_x64-setup.exe",
        browser_download_url: "https://example.invalid/old-setup.exe",
        size: 14801432,
        digest:
          "sha256:8e812dd3a9efe098b9086dd7762b1a9ffe9cb48d0e0effeb6dfec824a4f49520",
      },
    ],
  },
  {
    tag_name: "v0.95.0-beta.0",
    name: "Draft release",
    draft: true,
    prerelease: true,
    published_at: "2026-12-02T00:00:00Z",
    html_url: "https://example.invalid/draft",
    assets: [
      {
        name: "RecompLauncher_0.95.0-beta.0_x64-setup.exe",
        browser_download_url: "https://example.invalid/draft-setup.exe",
        size: 1,
        digest: "sha256:00",
      },
    ],
  },
];

const release = (overrides: Partial<RecompLauncherRelease> = {}) =>
  ({
    tag: "v0.95.0-beta.1",
    version: "0.95.0-beta.1",
    name: "RecompLauncher 0.95 Beta 1",
    publishedAt: "2026-12-03T22:59:07Z",
    url: "https://example.invalid/release",
    archive: "nsis",
    asset: {
      name: "RecompLauncher_0.95.0-beta.1_x64-setup.exe",
      url: "https://example.invalid/setup.exe",
      size: 1024,
      sha256:
        "8f992010b74f2e90de9d33169570a39c1f969cd5efe0574f1fc6afb733ae0fea",
    },
    ...overrides,
  }) satisfies RecompLauncherRelease;

const makeIo = (
  overrides: Partial<RecompLauncherInstallIo> = {}
): RecompLauncherInstallIo => ({
  download: async (_url, destination) => {
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, "installer-bytes");
  },
  verifyChecksum: async () => {},
  // The real installer carries recomplauncher.exe next to its $PLUGINSDIR.
  extractInstaller: async (_archive, outputDir) => {
    await fsp.mkdir(path.join(outputDir, "$PLUGINSDIR"), { recursive: true });
    await fsp.writeFile(
      path.join(outputDir, "$PLUGINSDIR", "System.dll"),
      "dll"
    );
    await fsp.writeFile(
      path.join(outputDir, "recomplauncher.exe"),
      "fake-binary"
    );
  },
  copy: (from, to) => fsp.copyFile(from, to),
  chmod: (filePath, mode) => fsp.chmod(filePath, mode),
  ...overrides,
});

const withWorkspace = async (
  run: (paths: {
    root: string;
    installDir: string;
    workDir: string;
  }) => Promise<void>
) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-recomp-app-"));
  try {
    await run({
      root,
      installDir: path.join(root, "recomplauncher"),
      workDir: path.join(root, "downloads"),
    });
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
};

test("selects the installable asset for each supported system", () => {
  const assets = [
    {
      name: "RecompLauncher_0.95.0-beta.1_amd64.AppImage",
      url: "https://example.invalid/appimage",
      size: 94,
      digest: "sha256:CBEB4A4C85F0",
    },
    {
      name: "RecompLauncher_0.95.0-beta.1_x64-setup.exe",
      url: "https://example.invalid/setup.exe",
      size: 15,
      digest: "sha256:8F992010B74F",
    },
    {
      name: "RecompLauncher_0.95.0-beta.1_aarch64.dmg",
      url: "https://example.invalid/dmg",
      size: 14,
      digest: "sha256:4B38BA2B1876",
    },
  ];

  const windows = selectRecompLauncherAsset(assets, "win32", "x64");
  assert.equal(windows?.archive, "nsis");
  assert.equal(
    windows?.asset.name,
    "RecompLauncher_0.95.0-beta.1_x64-setup.exe"
  );
  assert.equal(windows?.asset.sha256, "8f992010b74f");

  const linux = selectRecompLauncherAsset(assets, "linux", "x64");
  assert.equal(linux?.archive, "appimage");

  // No build GNF can install: macOS only ships a dmg, Linux arm64 nothing.
  assert.equal(selectRecompLauncherAsset(assets, "darwin", "arm64"), null);
  assert.equal(selectRecompLauncherAsset(assets, "linux", "arm64"), null);
});

test("orders beta versions so a later beta counts as an update", () => {
  assert.equal(
    compareRecompLauncherVersions("0.95.0-beta.1", "0.90.0-beta.70"),
    1
  );
  assert.equal(
    compareRecompLauncherVersions("0.90.0-beta.70", "0.90.0-beta.71"),
    -1
  );
  assert.equal(compareRecompLauncherVersions("0.95.0-beta.1", "0.95.0"), -1);
  assert.equal(compareRecompLauncherVersions("0.95.0", "0.95.0"), 0);
});

test("picks the newest published release and skips drafts", () => {
  const releases = parseRecompLauncherReleases(releaseFixture, "win32", "x64");
  assert.equal(releases.length, 2);
  const latest = pickLatestRecompLauncherRelease(releases);
  assert.equal(latest?.version, "0.95.0-beta.1");
  assert.equal(latest?.archive, "nsis");
  assert.equal(
    latest?.asset.sha256,
    "8f992010b74f2e90de9d33169570a39c1f969cd5efe0574f1fc6afb733ae0fea"
  );
});

test("installs a verified release and records the version", async () => {
  await withWorkspace(async ({ installDir, workDir }) => {
    let verified = 0;
    const record = await installRecompLauncherApp({
      release: release(),
      installDir,
      workDir,
      platform: "win32",
      io: makeIo({
        verifyChecksum: async (_file, expected) => {
          verified += 1;
          assert.equal(expected, release().asset.sha256);
        },
      }),
      now: () => new Date("2026-12-05T00:00:00.000Z"),
    });

    assert.equal(verified, 1);
    assert.equal(record.version, "0.95.0-beta.1");
    assert.equal(record.executable, "recomplauncher.exe");
    assert.equal(record.installedAt, "2026-12-05T00:00:00.000Z");

    const stored = await readRecompLauncherInstallRecord(installDir);
    assert.equal(stored?.record.version, "0.95.0-beta.1");
    assert.ok(stored?.executablePath.endsWith("recomplauncher.exe"));
    await assert.doesNotReject(
      fsp.access(path.join(installDir, RECOMPLAUNCHER_RECORD_FILE))
    );
    // Installer chrome is not part of the installed application.
    await assert.rejects(fsp.access(path.join(installDir, "$PLUGINSDIR")));
    // The download is not left in the work folder.
    assert.deepEqual(await fsp.readdir(workDir), []);
  });
});

test("an update replaces the build and advances the recorded version", async () => {
  await withWorkspace(async ({ installDir, workDir }) => {
    await installRecompLauncherApp({
      release: release(),
      installDir,
      workDir,
      platform: "win32",
      io: makeIo(),
    });

    const updated = await installRecompLauncherApp({
      release: release({
        version: "0.90.0-beta.71",
        tag: "v0.90.0-beta.71",
      }),
      installDir,
      workDir,
      platform: "win32",
      io: makeIo({
        extractInstaller: async (_archive, outputDir) => {
          await fsp.writeFile(
            path.join(outputDir, "recomplauncher.exe"),
            "new-binary"
          );
        },
      }),
    });

    assert.equal(updated.version, "0.90.0-beta.71");
    const stored = await readRecompLauncherInstallRecord(installDir);
    assert.equal(stored?.record.version, "0.90.0-beta.71");
    assert.equal(
      await fsp.readFile(path.join(installDir, "recomplauncher.exe"), "utf8"),
      "new-binary"
    );
    // No staging or previous folder survives a successful update.
    assert.deepEqual(await fsp.readdir(workDir), []);
  });
});

test("a checksum mismatch leaves the previous install untouched", async () => {
  await withWorkspace(async ({ installDir, workDir }) => {
    await installRecompLauncherApp({
      release: release(),
      installDir,
      workDir,
      platform: "win32",
      io: makeIo(),
    });
    const before = await fsp.readFile(
      path.join(installDir, "recomplauncher.exe"),
      "utf8"
    );

    await assert.rejects(
      installRecompLauncherApp({
        release: release({
          version: "0.90.0-beta.71",
          tag: "v0.90.0-beta.71",
        }),
        installDir,
        workDir,
        platform: "win32",
        io: makeIo({
          verifyChecksum: async () => {
            throw new Error("recomplauncher/checksum-mismatch");
          },
        }),
      }),
      /checksum-mismatch/
    );

    const stored = await readRecompLauncherInstallRecord(installDir);
    assert.equal(stored?.record.version, "0.95.0-beta.1");
    assert.equal(
      await fsp.readFile(path.join(installDir, "recomplauncher.exe"), "utf8"),
      before
    );
    assert.deepEqual(await fsp.readdir(workDir), []);
  });
});

test("a package without the launcher executable is refused", async () => {
  await withWorkspace(async ({ installDir, workDir }) => {
    await installRecompLauncherApp({
      release: release(),
      installDir,
      workDir,
      platform: "win32",
      io: makeIo(),
    });

    await assert.rejects(
      installRecompLauncherApp({
        release: release({ version: "0.90.0-beta.71" }),
        installDir,
        workDir,
        platform: "win32",
        io: makeIo({
          extractInstaller: async (_archive, outputDir) => {
            await fsp.writeFile(path.join(outputDir, "readme.txt"), "benign");
          },
        }),
      }),
      /recomplauncher\/executable-missing/
    );

    const stored = await readRecompLauncherInstallRecord(installDir);
    assert.equal(stored?.record.version, "0.95.0-beta.1");
  });
});

test("carries the registry version of an external install", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-recomp-reg-"));
  try {
    const externalDir = path.join(root, "D", "Games", "RecompLauncher");
    await fsp.mkdir(externalDir, { recursive: true });
    await fsp.writeFile(path.join(externalDir, "recomplauncher.exe"), "exe");

    const found = await findRecompLauncherExternalInstall({
      platform: "win32",
      env: {},
      registryInstalls: [{ root: externalDir, version: "0.94.0-beta.7" }],
    });
    assert.equal(found?.root, externalDir);
    assert.equal(found?.version, "0.94.0-beta.7");
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("finds a copy outside GNF and never mistakes the managed folder for one", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-recomp-ext-"));
  try {
    const externalDir = path.join(root, "Programs", "RecompLauncher");
    const managedDir = path.join(root, "managed", "recomplauncher");
    await fsp.mkdir(externalDir, { recursive: true });
    await fsp.mkdir(managedDir, { recursive: true });
    await fsp.writeFile(path.join(externalDir, "recomplauncher.exe"), "exe");
    await fsp.writeFile(path.join(managedDir, "recomplauncher.exe"), "exe");

    const found = await findRecompLauncherExternalInstall({
      platform: "win32",
      env: { RECOMPLAUNCHER_APP_DIR: externalDir },
      managedInstallDir: managedDir,
    });
    assert.equal(found?.root, externalDir);
    assert.equal(
      found?.executablePath,
      path.join(externalDir, "recomplauncher.exe")
    );

    const onlyManaged = await findRecompLauncherExternalInstall({
      platform: "win32",
      env: { RECOMPLAUNCHER_APP_DIR: managedDir },
      managedInstallDir: managedDir,
    });
    assert.equal(onlyManaged, null);
  } finally {
    await fsp.rm(root, { recursive: true, force: true });
  }
});

test("explains an external install instead of a duplicate download", () => {
  const message = describeRecompLauncherInstallError(
    new Error("recomplauncher/external-install:C:\\Games\\RecompLauncher")
  );
  assert.match(message, /will use that copy/);
  assert.match(message, /did not install a second one/);
  assert.match(message, /C:\\Games\\RecompLauncher/);
});

test("removes only the copy GNF installed", async () => {
  await withWorkspace(async ({ installDir, workDir }) => {
    // Nothing recorded: a folder that merely looks like an install is kept.
    await fsp.mkdir(installDir, { recursive: true });
    await fsp.writeFile(path.join(installDir, "notes.txt"), "keep");
    assert.equal(
      await removeRecompLauncherInstall({ installDir, workDir }),
      false
    );
    assert.equal(
      await fsp.readFile(path.join(installDir, "notes.txt"), "utf8"),
      "keep"
    );

    await installRecompLauncherApp({
      release: release(),
      installDir,
      workDir,
      platform: "win32",
      io: makeIo(),
    });
    assert.equal(
      await removeRecompLauncherInstall({ installDir, workDir }),
      true
    );
    await assert.rejects(fsp.access(installDir));
    await assert.rejects(fsp.access(workDir));
    assert.equal(
      await removeRecompLauncherInstall({ installDir, workDir }),
      false
    );
  });
});

test("status uses an external build as-is and offers no managed update", () => {
  const external = {
    root: path.join("C:", "Users", "player", "RecompLauncher"),
    executablePath: path.join(
      "C:",
      "Users",
      "player",
      "RecompLauncher",
      "recomplauncher.exe"
    ),
    version: "0.94.0",
  };
  const status = buildRecompLauncherAppStatus({
    installed: null,
    external,
    installDir: path.join("C:", "profile", "recomplauncher"),
    latestVersion: "0.95.0-beta.1",
    releaseError: null,
    supported: true,
  });

  assert.equal(status.source, "external");
  assert.equal(status.installedVersion, "0.94.0");
  assert.equal(status.externalVersion, "0.94.0");
  assert.equal(status.managedRecordPresent, false);
  assert.equal(status.installPath, external.root);
  assert.equal(status.executablePath, external.executablePath);
  assert.equal(status.updateAvailable, true);
  assert.equal(status.latestVersion, "0.95.0-beta.1");
});

test("a damaged managed record is still removable", () => {
  const status = buildRecompLauncherAppStatus({
    installed: null,
    installDir: path.join("C:", "profile", "recomplauncher"),
    managedRecordPresent: true,
    latestVersion: null,
    releaseError: "offline",
    supported: true,
  });

  assert.equal(status.source, null);
  assert.equal(status.managedRecordPresent, true);
  assert.equal(status.installedVersion, null);
});

test("reports honest status for each install state", () => {
  const installed = {
    record: {
      version: "0.90.0-beta.70",
      installedAt: "2026-12-01T00:00:00.000Z",
      assetName: "setup.exe",
      sha256: null,
      archive: "nsis" as const,
      sourceUrl: "https://example.invalid",
      executable: "recomplauncher.exe",
    },
    executablePath: path.join(
      "C:",
      "gnf",
      "recomplauncher",
      "recomplauncher.exe"
    ),
  };

  const outdated = buildRecompLauncherAppStatus({
    installed,
    installDir: path.join("C:", "gnf", "recomplauncher"),
    latestVersion: "0.95.0-beta.1",
    releaseError: null,
    supported: true,
  });
  assert.equal(outdated.updateAvailable, true);
  assert.equal(outdated.installedVersion, "0.90.0-beta.70");

  const current = buildRecompLauncherAppStatus({
    installed: {
      ...installed,
      record: { ...installed.record, version: "0.95.0-beta.1" },
    },
    installDir: path.join("C:", "gnf", "recomplauncher"),
    latestVersion: "0.95.0-beta.1",
    releaseError: null,
    supported: true,
  });
  assert.equal(current.updateAvailable, false);

  const missing = buildRecompLauncherAppStatus({
    installed: null,
    installDir: path.join("C:", "gnf", "recomplauncher"),
    latestVersion: "0.95.0-beta.1",
    releaseError: "GitHub did not answer.",
    supported: true,
  });
  assert.equal(missing.installedVersion, null);
  assert.equal(missing.updateAvailable, false);
  assert.equal(missing.releaseError, "GitHub did not answer.");

  const mac = buildRecompLauncherAppStatus({
    installed: null,
    installDir: "/tmp/recomplauncher",
    latestVersion: null,
    releaseError: null,
    supported: false,
    platform: "darwin",
    arch: "arm64",
  });
  assert.match(mac.unsupportedReason ?? "", /macOS disk image/);
});

test("turns install failures into actionable sentences", () => {
  assert.match(
    describeRecompLauncherInstallError(
      new Error("recomplauncher/checksum-mismatch"),
      "win32"
    ),
    /did not match the SHA-256/
  );
  assert.match(
    describeRecompLauncherInstallError(
      new Error("recomplauncher/checksum-missing"),
      "win32"
    ),
    /no SHA-256/
  );
  const locked = Object.assign(new Error("EBUSY"), { code: "EBUSY" });
  assert.match(
    describeRecompLauncherInstallError(locked, "win32"),
    /folder is in use/
  );
  const offline = Object.assign(new Error("getaddrinfo"), {
    code: "ENOTFOUND",
  });
  assert.match(
    describeRecompLauncherInstallError(offline, "win32"),
    /could not be reached/
  );
  assert.match(
    describeRecompLauncherInstallError(
      new Error("recomplauncher/executable-missing"),
      "linux"
    ),
    /RecompLauncher\.AppImage/
  );
  assert.match(
    describeRecompLauncherInstallError(new Error("boom"), "win32"),
    /boom/
  );
});
