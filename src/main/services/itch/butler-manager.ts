import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import axios from "axios";

import { SystemPath } from "@main/services/system-path";
import { logger } from "@main/services/logger";
import { SevenZip } from "@main/services/7zip";
import { getButlerChannel, getButlerExecutableName } from "./butler-channel.js";

const execFileAsync = promisify(execFile);
const BUTLER_CHANNEL_HOST = "https://broth.itch.zone";
const MAX_BUTLER_ARCHIVE_BYTES = 64 * 1024 * 1024;

export { getButlerChannel, getButlerExecutableName } from "./butler-channel.js";

const hashFile = async (filePath: string) =>
  createHash("sha256")
    .update(await fsp.readFile(filePath))
    .digest("hex");

const listVersionButlers = async (root: string): Promise<string[]> => {
  const versions = path.join(root, "versions");
  try {
    const entries = await fsp.readdir(versions, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => right.name.localeCompare(left.name))
      .map((entry) =>
        path.join(versions, entry.name, getButlerExecutableName())
      )
      .filter((candidate) => fs.existsSync(candidate));
  } catch {
    return [];
  }
};

export const getExistingButlerCandidates = async (): Promise<string[]> => {
  const home = os.homedir();
  const roots: string[] = [];

  if (process.platform === "win32") {
    if (process.env.LOCALAPPDATA) {
      roots.push(
        path.join(process.env.LOCALAPPDATA, "itch", "broth", "butler")
      );
    }
    if (process.env.APPDATA) {
      roots.push(path.join(process.env.APPDATA, "itch", "broth", "butler"));
    }
  } else if (process.platform === "darwin") {
    roots.push(
      path.join(
        home,
        "Library",
        "Application Support",
        "itch",
        "broth",
        "butler"
      )
    );
  } else {
    roots.push(path.join(home, ".config", "itch", "broth", "butler"));
    roots.push(path.join(home, ".itch", "broth", "butler"));
  }

  return (
    await Promise.all(
      roots.map(async (root) => {
        const direct = path.join(root, getButlerExecutableName());
        return [direct, ...(await listVersionButlers(root))];
      })
    )
  ).flat();
};

const MANAGED_BUTLER_DIRECTORY = () =>
  path.join(SystemPath.getPath("userData"), "tools", "butler");

const MANAGED_RECORD = () =>
  path.join(MANAGED_BUTLER_DIRECTORY(), "installed.json");

interface ButlerInstallRecord {
  channel: string;
  digest: string;
  installedAt: string;
}

const readInstallRecord = async (): Promise<ButlerInstallRecord | null> => {
  try {
    const parsed = JSON.parse(
      await fsp.readFile(MANAGED_RECORD(), "utf8")
    ) as ButlerInstallRecord;
    if (
      typeof parsed.channel !== "string" ||
      typeof parsed.digest !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const verifyButlerBinary = async (
  executable: string,
  signal?: AbortSignal
): Promise<boolean> => {
  try {
    const stats = await fsp.stat(executable);
    if (!stats.isFile() || stats.size === 0) return false;
    if (process.platform !== "win32") {
      await fsp.chmod(executable, 0o755).catch(() => {});
    }
    const { stdout } = await execFileAsync(executable, ["--version"], {
      timeout: 15_000,
      signal,
      windowsHide: true,
    });
    return /\d+\.\d+/.test(stdout);
  } catch {
    return false;
  }
};

const findManagedButler = async (
  signal?: AbortSignal
): Promise<string | null> => {
  const executable = path.join(
    MANAGED_BUTLER_DIRECTORY(),
    getButlerExecutableName()
  );
  const record = await readInstallRecord();
  if (!record || !fs.existsSync(executable)) return null;
  if ((await hashFile(executable).catch(() => null)) !== record.digest) {
    logger.warn("[itch] managed Butler failed its integrity check");
    return null;
  }
  if (!(await verifyButlerBinary(executable, signal))) return null;
  return executable;
};

const findExtractedButler = async (
  root: string,
  depth = 0
): Promise<string | null> => {
  if (depth > 3) return null;
  const entries = await fsp.readdir(root, { withFileTypes: true });
  const direct = entries.find(
    (entry) => entry.isFile() && entry.name === getButlerExecutableName()
  );
  if (direct) return path.join(root, direct.name);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = await findExtractedButler(
      path.join(root, entry.name),
      depth + 1
    );
    if (found) return found;
  }
  return null;
};

const installManagedButler = async (signal?: AbortSignal): Promise<string> => {
  const channel = getButlerChannel();
  const directory = MANAGED_BUTLER_DIRECTORY();
  const staging = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-butler-"));
  const archive = path.join(staging, "butler.zip");

  try {
    const response = await axios.get<ArrayBuffer>(
      `${BUTLER_CHANNEL_HOST}/butler/${channel}/LATEST/archive/default`,
      {
        responseType: "arraybuffer",
        maxContentLength: MAX_BUTLER_ARCHIVE_BYTES,
        maxRedirects: 5,
        timeout: 60_000,
        signal,
        headers: { "User-Agent": "Hydra-More-Integrations/ButlerManager" },
      }
    );
    const bytes = Buffer.from(response.data);
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BUTLER_ARCHIVE_BYTES) {
      throw new Error("itch-butler-download-invalid");
    }
    await fsp.writeFile(archive, bytes, { flag: "wx" });

    const entries = await SevenZip.listEntries(archive);
    if (
      entries.length === 0 ||
      entries.length > 100 ||
      entries.reduce((total, entry) => total + entry.size, 0) >
        128 * 1024 * 1024
    ) {
      throw new Error("itch-butler-archive-invalid");
    }

    signal?.throwIfAborted();
    await SevenZip.extractFile({ filePath: archive, outputPath: staging });
    signal?.throwIfAborted();
    const extracted = await findExtractedButler(staging);
    if (!extracted) throw new Error("itch-butler-executable-missing");
    if (!(await verifyButlerBinary(extracted, signal))) {
      throw new Error("itch-butler-executable-invalid");
    }

    signal?.throwIfAborted();
    await fsp.rm(directory, { recursive: true, force: true });
    await fsp.mkdir(directory, { recursive: true });
    const destination = path.join(directory, getButlerExecutableName());
    await fsp.copyFile(extracted, destination);
    if (process.platform !== "win32") await fsp.chmod(destination, 0o755);

    const record: ButlerInstallRecord = {
      channel,
      digest: await hashFile(destination),
      installedAt: new Date().toISOString(),
    };
    await fsp.writeFile(MANAGED_RECORD(), JSON.stringify(record, null, 2));
    return destination;
  } finally {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
};

/**
 * Resolves Butler without requiring the user to locate a file manually:
 * managed install → itch app install → download the official stable build.
 */
export const ensureButlerExecutable = async (
  signal?: AbortSignal
): Promise<string> => {
  signal?.throwIfAborted();
  const managed = await findManagedButler(signal);
  signal?.throwIfAborted();
  if (managed) return managed;

  for (const candidate of await getExistingButlerCandidates()) {
    signal?.throwIfAborted();
    if (await verifyButlerBinary(candidate, signal)) return candidate;
  }

  logger.info("[itch] installing the official Butler build");
  return installManagedButler(signal);
};
