#!/usr/bin/env node

/**
 * Packaged Windows portable verification.
 *
 * Runs the real portable executable from an isolated sandbox so it can never
 * touch the developer's own profile: the exe is copied to a scratch folder,
 * APPDATA/TEMP are redirected into that folder, and only the sandbox is
 * removed afterwards. It checks what unit tests cannot:
 *   - a per-user profile is copied beside the exe and the original is kept,
 *   - a stale %TEMP% registration is repaired to the portable exe,
 *   - a relocated exe registers its new path,
 *   - cold-start and running-instance deep links are both delivered.
 *
 * Usage:
 *   node scripts/verify-windows-portable.mjs --app "dist/GNF Launcher 1.0.0-beta.3-portable.exe"
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const REG_KEY_LEAF = "HKCU\\Software\\Classes\\hydralauncher";
const REG_KEY = `${REG_KEY_LEAF}\\shell\\open\\command`;

const args = process.argv.slice(2);
const appIndex = args.indexOf("--app");
const sourceApp =
  appIndex >= 0 && args[appIndex + 1]
    ? path.resolve(args[appIndex + 1])
    : undefined;

if (process.platform !== "win32") {
  console.error("verify-windows-portable must run on Windows");
  process.exit(1);
}

if (!sourceApp || !fs.existsSync(sourceApp)) {
  console.error("Pass an existing portable executable with --app <path>");
  process.exit(1);
}

const sandbox = path.join(
  path.dirname(sourceApp),
  `.portable-verify-${process.pid}`
);
const appDirectory = path.join(sandbox, "app");
const app = path.join(appDirectory, path.basename(sourceApp));
const sandboxTemp = path.join(sandbox, "temp");
const sandboxAppData = path.join(sandbox, "appdata");
const sandboxLocalAppData = path.join(sandbox, "localappdata");
const portableData = path.join(appDirectory, "GNF-Portable-Data");
const adoptedProfile = path.join(sandboxAppData, "GNFLauncher");
const childEnv = {
  ...process.env,
  APPDATA: sandboxAppData,
  LOCALAPPDATA: sandboxLocalAppData,
  TEMP: sandboxTemp,
  TMP: sandboxTemp,
};

const rmrf = (target) => {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    // A terminating Electron process can hold a Windows file for a moment.
  }
};

const logFiles = () => {
  const directory = path.join(portableData, "logs");
  try {
    return fs
      .readdirSync(directory)
      .filter((entry) => entry.endsWith(".txt"))
      .map((entry) => path.join(directory, entry));
  } catch {
    return [];
  }
};

const readLogsAt = (profile) => {
  const directory = path.join(profile, "logs");
  try {
    return fs
      .readdirSync(directory)
      .filter((entry) => entry.endsWith(".txt"))
      .map((entry) => {
        try {
          return fs.readFileSync(path.join(directory, entry), "utf8");
        } catch {
          return "";
        }
      })
      .join("\n");
  } catch {
    return "";
  }
};

const readLogs = () => readLogsAt(portableData);

const readRegistration = () => {
  const result = spawnSync("reg", ["query", REG_KEY, "/ve"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return result.status === 0 ? (result.stdout ?? "") : "";
};

const readRegistrationCommand = () => {
  const match = readRegistration().match(/REG_SZ\s+(.+?)\s*$/m);
  return match?.[1]?.trim() ?? "";
};

const writeRegistration = (command) =>
  spawnSync("reg", ["add", REG_KEY, "/ve", "/d", command, "/f"], {
    windowsHide: true,
  });

const removeRegistration = () =>
  spawnSync("reg", ["delete", REG_KEY_LEAF, "/f"], { windowsHide: true });

const exportRegistration = (backupPath) =>
  spawnSync("reg", ["export", REG_KEY_LEAF, backupPath, "/y"], {
    windowsHide: true,
  }).status === 0;

const importRegistration = (backupPath) =>
  spawnSync("reg", ["import", backupPath], { windowsHide: true }).status === 0;

const launchAt = (executable, extraArgs = []) =>
  spawn(executable, extraArgs, {
    env: childEnv,
    stdio: "ignore",
    windowsHide: false,
  });

const launch = (extraArgs = []) => launchAt(app, extraArgs);

const stop = (child) => {
  if (!child?.pid) return;

  spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
    stdio: "ignore",
    windowsHide: true,
  });
};

const waitFor = async (label, timeoutMs, check) => {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await delay(2_000);
  }

  throw new Error(`Timed out waiting for ${label}`);
};

const resetSandboxProfile = () => {
  stopAll();
  rmrf(portableData);
  rmrf(adoptedProfile);
};

const stopAll = () => {
  // Portable launchers and the extracted app both run from the sandbox temp.
  spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${sandbox.replaceAll("'", "''")}*' } | Stop-Process -Force -ErrorAction SilentlyContinue`,
    ],
    { stdio: "ignore", windowsHide: true }
  );
};

const writeOldFile = (filePath, contents) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
  const old = new Date(Date.now() - 30 * 60_000);
  fs.utimesSync(filePath, old, old);
  fs.utimesSync(path.dirname(filePath), old, old);
};

const checkProfileAdoption = async () => {
  resetSandboxProfile();
  const databaseMarker = `gnf-beta3-${process.pid}`;
  writeOldFile(
    path.join(adoptedProfile, "hydra-db", "CURRENT"),
    `${databaseMarker}\n`
  );
  writeOldFile(
    path.join(adoptedProfile, "settings.json"),
    '{"language":"en"}\n'
  );
  writeOldFile(
    path.join(adoptedProfile, "gnf-verify-marker.txt"),
    `${databaseMarker}\n`
  );

  const child = launch(["--hidden"]);
  try {
    await waitFor("the portable profile copy", 180_000, () =>
      fs.existsSync(path.join(portableData, "hydra-db", "CURRENT"))
    );

    if (!fs.existsSync(path.join(adoptedProfile, "hydra-db", "CURRENT"))) {
      throw new Error("the original per-user profile was moved or deleted");
    }

    const copiedMarker = fs.readFileSync(
      path.join(portableData, "gnf-verify-marker.txt"),
      "utf8"
    );
    if (copiedMarker !== `${databaseMarker}\n`) {
      throw new Error("the copied profile does not contain the source marker");
    }

    console.log("profile adoption: copied beside the exe, original kept");
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const checkActiveProfileIsNotImported = async () => {
  resetSandboxProfile();
  const current = path.join(adoptedProfile, "hydra-db", "CURRENT");
  writeOldFile(current, "MANIFEST-000001\n");
  fs.utimesSync(current, new Date(), new Date());

  const child = launch(["--hidden"]);
  try {
    await waitFor("the active-profile import decision", 120_000, () =>
      readLogsAt(adoptedProfile).includes("profile-looks-active")
    );

    if (child.exitCode !== null) {
      throw new Error("the app exited during the active-profile check");
    }

    if (fs.existsSync(path.join(portableData, "hydra-db", "CURRENT"))) {
      throw new Error("a recently written database was imported");
    }

    console.log("active profile: database left in place, import deferred");
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const checkRegistrationRepair = async () => {
  resetSandboxProfile();
  const staleExecutable = path.join(
    sandboxTemp,
    "stale-extraction",
    "GNF Launcher.exe"
  );
  writeRegistration(`"${staleExecutable}" "%1"`);

  const child = launch(["--hidden"]);
  try {
    const command = await waitFor("the portable registration", 180_000, () => {
      const registration = readRegistration();
      return registration.includes(app) ? registration : "";
    });

    if (command.includes(sandboxTemp)) {
      throw new Error(`a temporary extraction is registered: ${command}`);
    }

    console.log("deep link registration: stable portable executable");
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const checkRelocatedExecutable = async () => {
  const relocatedDirectory = path.join(sandbox, "relocated");
  const relocatedApp = path.join(relocatedDirectory, path.basename(app));
  fs.mkdirSync(relocatedDirectory, { recursive: true });
  fs.copyFileSync(app, relocatedApp);

  const child = launchAt(relocatedApp, ["--hidden"]);

  try {
    const command = await waitFor("the relocated registration", 180_000, () => {
      const registration = readRegistration();
      return registration.includes(relocatedApp) ? registration : "";
    });

    if (command.includes(app)) {
      throw new Error(`the moved exe kept the old registration: ${command}`);
    }

    console.log("relocated executable: registration follows the new path");
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const checkDeepLinkDelivery = async () => {
  resetSandboxProfile();
  const coldLink =
    "hydralauncher://install-theme?theme=gnf-ci&authorId=1&authorName=GNF";
  const runningLink =
    "hydralauncher://install-source?url=https%3A%2F%2Fexample.test%2Fsource.json";

  const primary = launch([coldLink]);
  try {
    await waitFor("the cold-start deep link", 180_000, () =>
      readLogs().includes("install-theme")
    );

    if (primary.exitCode !== null) {
      throw new Error("the app exited after the cold-start link");
    }

    const second = launch([runningLink]);
    try {
      await waitFor("the running-instance deep link", 120_000, () =>
        readLogs().includes("install-source")
      );
      await waitFor(
        "the second instance to hand over and exit",
        60_000,
        () => second.exitCode !== null
      );

      if (primary.exitCode !== null) {
        throw new Error(
          "the running instance did not receive the link; the second launch became primary"
        );
      }
    } finally {
      stop(second);
    }

    console.log("deep link delivery: cold start and running instance");
  } finally {
    stop(primary);
    await delay(2_000);
  }
};

const prepareSandbox = () => {
  rmrf(sandbox);
  fs.mkdirSync(appDirectory, { recursive: true });
  fs.mkdirSync(sandboxTemp, { recursive: true });
  fs.mkdirSync(sandboxAppData, { recursive: true });
  fs.mkdirSync(sandboxLocalAppData, { recursive: true });
  fs.copyFileSync(sourceApp, app);
};

const dumpDiagnostics = (error) => {
  const directory = path.join(process.cwd(), "portable-verify-failure");
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, "error.txt"),
    error instanceof Error ? (error.stack ?? error.message) : String(error)
  );
  fs.writeFileSync(
    path.join(directory, "registration.txt"),
    readRegistration()
  );

  for (const [name, profile] of [
    ["per-user", adoptedProfile],
    ["portable", portableData],
  ]) {
    const logs = readLogsAt(profile);
    if (logs) {
      fs.writeFileSync(path.join(directory, `${name}-logs.txt`), logs);
    }
  }
};

const main = async () => {
  prepareSandbox();
  const registrationBackup = path.join(sandbox, "registration.reg");
  const hasExistingRegistration = readRegistrationCommand().length > 0;

  try {
    if (hasExistingRegistration && !exportRegistration(registrationBackup)) {
      throw new Error(
        "could not back up the existing hydralauncher registration"
      );
    }

    await checkProfileAdoption();
    await checkActiveProfileIsNotImported();
    await checkRegistrationRepair();
    await checkRelocatedExecutable();
    await checkDeepLinkDelivery();
  } catch (error) {
    dumpDiagnostics(error);
    throw error;
  } finally {
    stopAll();
    if (hasExistingRegistration) {
      if (!importRegistration(registrationBackup)) {
        console.error("could not restore the original registration");
        process.exitCode = 1;
      }
    } else {
      removeRegistration();
    }
    rmrf(sandbox);
  }

  console.log("portable verification passed");
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
