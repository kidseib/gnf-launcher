#!/usr/bin/env node

/**
 * Packaged Windows portable verification.
 *
 * Runs the real portable executable and checks the behaviour unit tests cannot
 * reach: the registry command Windows will use for `hydralauncher://` links,
 * repair of a stale temporary registration, one-time profile adoption and
 * delivery of a cold-start and a running-instance deep link.
 *
 * Usage:
 *   node scripts/verify-windows-portable.mjs --app "dist/GNF Launcher 1.0.0-beta.3-portable.exe"
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const args = process.argv.slice(2);
const appIndex = args.indexOf("--app");
const app =
  appIndex >= 0 && args[appIndex + 1]
    ? path.resolve(args[appIndex + 1])
    : undefined;

if (process.platform !== "win32") {
  console.error("verify-windows-portable must run on Windows");
  process.exit(1);
}

if (!app || !fs.existsSync(app)) {
  console.error("Pass an existing portable executable with --app <path>");
  process.exit(1);
}

const REG_KEY = "HKCU\\Software\\Classes\\hydralauncher\\shell\\open\\command";
const REG_ROOT = "HKCU\\Software\\Classes\\hydralauncher";
const appDirectory = path.dirname(app);
const portableDataCandidates = [
  path.join(appDirectory, "GNF-Portable-Data"),
  path.join(appDirectory, "Hydra-Portable-Data"),
];
const appData = process.env.APPDATA;
const adoptedProfile = appData ? path.join(appData, "GNFLauncher") : undefined;

const portableData = () =>
  portableDataCandidates.find((candidate) => fs.existsSync(candidate)) ??
  portableDataCandidates[0];

const logFiles = () => {
  const directory = path.join(portableData(), "logs");
  try {
    return fs
      .readdirSync(directory)
      .filter((entry) => entry.endsWith(".txt"))
      .map((entry) => path.join(directory, entry));
  } catch {
    return [];
  }
};

const readLogs = () =>
  logFiles()
    .map((file) => {
      try {
        return fs.readFileSync(file, "utf8");
      } catch {
        return "";
      }
    })
    .join("\n");

const readRegistration = () => {
  const result = spawnSync("reg", ["query", REG_KEY, "/ve"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return result.status === 0 ? (result.stdout ?? "") : "";
};

const writeRegistration = (command) =>
  spawnSync("reg", ["add", REG_KEY, "/ve", "/d", command, "/f"], {
    windowsHide: true,
  });

const removeRegistration = () =>
  spawnSync("reg", ["delete", REG_ROOT, "/f"], { windowsHide: true });

const launch = (extraArgs = []) =>
  spawn(app, extraArgs, {
    stdio: "ignore",
    windowsHide: false,
    detached: false,
  });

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

const rmrf = (target) => {
  if (!target) return;
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    // A Windows file still locked by a terminating process is not fatal here.
  }
};

const writeFileWithOldTimestamp = (filePath, contents, minutesAgo) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents);
  const old = new Date(Date.now() - minutesAgo * 60_000);
  fs.utimesSync(filePath, old, old);
  fs.utimesSync(path.dirname(filePath), old, old);
};

const checkProfileAdoption = async () => {
  if (!adoptedProfile) {
    throw new Error("APPDATA is not set");
  }

  rmrf(portableDataCandidates[0]);
  rmrf(portableDataCandidates[1]);
  rmrf(adoptedProfile);

  writeFileWithOldTimestamp(
    path.join(adoptedProfile, "hydra-db", "CURRENT"),
    "MANIFEST-000001\n",
    30
  );
  writeFileWithOldTimestamp(
    path.join(adoptedProfile, "settings.json"),
    '{"language":"en"}\n',
    30
  );

  const child = launch(["--hidden"]);
  try {
    const copied = await waitFor(
      "the portable profile copy",
      150_000,
      () =>
        fs.existsSync(path.join(portableData(), "hydra-db", "CURRENT")) &&
        fs.existsSync(path.join(portableData(), "settings.json"))
    );

    if (!copied) throw new Error("profile was not copied");
    if (!fs.existsSync(path.join(adoptedProfile, "hydra-db", "CURRENT"))) {
      throw new Error("the original per-user profile was moved or deleted");
    }

    console.log(`profile adoption: copied to ${portableData()}`);
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const checkRegistrationRepair = async () => {
  const staleExecutable = path.join(
    os.tmpdir(),
    "gnf-stale",
    "GNF Launcher.exe"
  );
  writeRegistration(`"${staleExecutable}" "%1"`);

  const child = launch(["--hidden"]);
  try {
    const command = await waitFor("the portable registration", 150_000, () => {
      const registration = readRegistration();
      return registration.includes(app) ? registration : "";
    });

    if (command.toLowerCase().includes("\\temp\\")) {
      throw new Error(`a temporary extraction is registered: ${command}`);
    }

    console.log("deep link registration: stable portable executable");
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const checkDeepLinkDelivery = async () => {
  const logOffset = readLogs().length;
  const coldLink =
    "hydralauncher://install-theme?theme=gnf-ci&authorId=1&authorName=GNF";
  const runningLink =
    "hydralauncher://install-source?url=https%3A%2F%2Fexample.test%2Fsource.json";

  const child = launch([coldLink]);
  try {
    await waitFor("the cold-start deep link", 150_000, () =>
      readLogs().slice(logOffset).includes("install-theme")
    );

    const second = launch([runningLink]);
    try {
      await waitFor("the running-instance deep link", 120_000, () =>
        readLogs().slice(logOffset).includes("install-source")
      );
    } finally {
      stop(second);
    }

    console.log("deep link delivery: cold start and running instance");
  } finally {
    stop(child);
    await delay(2_000);
  }
};

const main = async () => {
  try {
    await checkProfileAdoption();
    await checkRegistrationRepair();
    await checkDeepLinkDelivery();
  } finally {
    removeRegistration();
    rmrf(portableDataCandidates[0]);
    rmrf(portableDataCandidates[1]);
    if (adoptedProfile) rmrf(adoptedProfile);
  }

  console.log("portable verification passed");
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
