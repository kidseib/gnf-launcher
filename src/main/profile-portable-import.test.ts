import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  PROFILE_RUNNING_MARKER_FILE,
  importProfileIntoPortableRoot,
  readProfileMarker,
} from "./profile-migration.js";

const withTempDir = (run: (directory: string) => void) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "hydra-mi-portable-")
  );
  try {
    run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
};

const makeProfile = (
  directory: string,
  entries: Record<string, string> = {}
) => {
  fs.mkdirSync(path.join(directory, "hydra-db"), { recursive: true });
  fs.writeFileSync(path.join(directory, "hydra-db", "CURRENT"), "ok");
  for (const [name, contents] of Object.entries(entries)) {
    const filePath = path.join(directory, name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }
};

const ageProfile = (directory: string) => {
  const past = new Date(Date.now() - 60 * 60_000);
  const database = path.join(directory, "hydra-db");
  fs.utimesSync(database, past, past);
  for (const entry of fs.readdirSync(database)) {
    fs.utimesSync(path.join(database, entry), past, past);
  }
};

test("imports a closed per-user profile into the portable folder", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source, {
      "settings.json": '{"language":"pt-BR"}',
      "themes/brand.css": "body { color: #E9F2FF }",
      "Backups/library.json": "{}",
      "Cache/blob.bin": "cache",
    });
    ageProfile(source);

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "imported");
    assert.equal(result.source, source);
    assert.equal(result.target, portableRoot);

    assert.equal(
      fs.readFileSync(path.join(portableRoot, "settings.json"), "utf8"),
      '{"language":"pt-BR"}'
    );
    assert.equal(
      fs.readFileSync(path.join(portableRoot, "themes", "brand.css"), "utf8"),
      "body { color: #E9F2FF }"
    );
    assert.equal(fs.existsSync(path.join(portableRoot, "Cache")), false);
    assert.equal(fs.existsSync(path.join(portableRoot, "Downloads")), false);

    // Adoption markers are not written by the import.
    assert.equal(readProfileMarker(portableRoot), null);

    // The source profile is preserved byte for byte.
    assert.equal(
      fs.readFileSync(path.join(source, "settings.json"), "utf8"),
      '{"language":"pt-BR"}'
    );
    assert.equal(fs.existsSync(path.join(source, "hydra-db", "CURRENT")), true);
  });
});

test("adopts a legacy per-user profile when the GNF folder does not exist", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const legacy = path.join(appData, "hydralauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(legacy);
    ageProfile(legacy);

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher", "HydraMoreIntegrations", "hydralauncher"],
    });

    assert.equal(result.status, "imported");
    assert.equal(result.source, legacy);
  });
});

test("skips when the portable folder already holds a profile", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(path.join(appData, "GNFLauncher"));
    makeProfile(portableRoot);

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "portable-profile-exists");
  });
});

test("never writes into a portable folder holding unknown files", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(path.join(appData, "GNFLauncher"));
    fs.mkdirSync(portableRoot);
    fs.writeFileSync(path.join(portableRoot, "notes.txt"), "keep me");

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "portable-folder-not-empty");
    assert.equal(
      fs.readFileSync(path.join(portableRoot, "notes.txt"), "utf8"),
      "keep me"
    );
  });
});

test("skips a profile that was written moments ago", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "pending");
    assert.equal(result.reason, "profile-looks-active");
    assert.equal(fs.existsSync(portableRoot), false);
  });
});

test("defers a profile that a running instance has locked", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);
    ageProfile(source);
    fs.writeFileSync(path.join(source, "SingletonLock"), "locked");

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "pending");
    assert.equal(result.reason, "profile-looks-active");
    assert.equal(fs.existsSync(portableRoot), false);
  });
});

test("skips when there is nothing to import", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    fs.mkdirSync(path.join(appData, "GNFLauncher"), { recursive: true });

    const result = importProfileIntoPortableRoot({
      portableRoot: path.join(root, "GNF-Portable-Data"),
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "no-existing-profile");
  });
});

test("honours the opt-out switch", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);
    ageProfile(source);

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
      disabled: true,
    });

    assert.equal(result.status, "skipped");
    assert.equal(result.reason, "disabled");
    assert.equal(fs.existsSync(portableRoot), false);
  });
});

test("leaves no staging folder and keeps the source when the copy fails", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);
    ageProfile(source);

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
      copy: (_source, target) => {
        fs.mkdirSync(path.join(target, "hydra-db"), { recursive: true });
        fs.writeFileSync(path.join(target, "hydra-db", "CURRENT"), "partial");
        throw new Error("disk full");
      },
    });

    assert.equal(result.status, "pending");
    assert.equal(result.reason, "disk full");
    assert.equal(fs.existsSync(portableRoot), false);

    const leftovers = fs
      .readdirSync(root)
      .filter((entry) => entry.includes(".import-"));
    assert.deepEqual(leftovers, []);
    assert.equal(fs.existsSync(path.join(source, "hydra-db", "CURRENT")), true);
  });
});

test("reports a non-portable launch without touching anything", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    makeProfile(path.join(appData, "GNFLauncher"));

    const result = importProfileIntoPortableRoot({
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.deepEqual(result, { status: "not-portable" });
  });
});

test("defers a profile that a live instance marked as in use", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);
    ageProfile(source);

    const child = spawn(
      process.execPath,
      ["-e", "setTimeout(() => {}, 60000)"],
      {
        stdio: "ignore",
      }
    );

    try {
      fs.writeFileSync(
        path.join(source, PROFILE_RUNNING_MARKER_FILE),
        JSON.stringify({ pid: child.pid })
      );

      const result = importProfileIntoPortableRoot({
        portableRoot,
        appDataPath: appData,
        folderNames: ["GNFLauncher"],
      });

      assert.equal(result.status, "pending");
      assert.equal(result.reason, "profile-looks-active");
      assert.equal(fs.existsSync(portableRoot), false);
    } finally {
      child.kill();
    }
  });
});

test("imports once the instance that marked the profile has exited", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);
    ageProfile(source);

    const finished = spawnSync(process.execPath, ["-e", "0"]);
    fs.writeFileSync(
      path.join(source, PROFILE_RUNNING_MARKER_FILE),
      JSON.stringify({ pid: finished.pid })
    );

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "imported");
  });
});

test("ignores a running marker whose pid was reused long ago", () => {
  withTempDir((root) => {
    const appData = path.join(root, "appdata");
    const source = path.join(appData, "GNFLauncher");
    const portableRoot = path.join(root, "GNF-Portable-Data");

    makeProfile(source);
    ageProfile(source);

    fs.writeFileSync(
      path.join(source, PROFILE_RUNNING_MARKER_FILE),
      JSON.stringify({
        pid: process.pid,
        startedAt: new Date(Date.now() - 9 * 60 * 60_000).toISOString(),
      })
    );

    const result = importProfileIntoPortableRoot({
      portableRoot,
      appDataPath: appData,
      folderNames: ["GNFLauncher"],
    });

    assert.equal(result.status, "imported");
  });
});
