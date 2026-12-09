import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

const defaultRun = async (file: string, args: string[]) => {
  const { stdout } = await execFile(file, args);
  return { stdout: String(stdout) };
};

/** A RecompLauncher entry from Windows' Add/remove programs registry. */
export interface RecompLauncherRegistryInstall {
  root: string;
  version: string | null;
}

const UNINSTALL_ROOTS = [
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
];

const VALUE_LINE = /^\s{4}([^\s]+)\s+REG_[A-Z_]+\s+(.*)$/;

const decode = (value: string) => value.split("\u0000").join("").trim();

const parseValues = (output: string) => {
  const values: Record<string, string> = {};
  for (const line of decode(output).split(/\r?\n/)) {
    const match = line.match(VALUE_LINE);
    if (match?.[1] && match[2] !== undefined) {
      values[match[1].toLowerCase()] = match[2].trim();
    }
  }
  return values;
};

/**
 * Reads the uninstall keys instead of guessing install folders, because
 * RecompLauncher's installer lets the user pick any location. The registry also
 * carries DisplayVersion, so an external copy can report whether it is current
 * without GNF ever writing to its folder.
 */
export const readRecompLauncherRegistryInstalls = async ({
  run = defaultRun,
  platform = process.platform,
}: {
  run?: (
    file: string,
    args: string[]
  ) => Promise<{ stdout: string; stderr?: string }>;
  platform?: NodeJS.Platform;
} = {}): Promise<RecompLauncherRegistryInstall[]> => {
  if (platform !== "win32") return [];

  const keys = new Set<string>();
  for (const root of UNINSTALL_ROOTS) {
    let stdout = "";
    try {
      ({ stdout } = await run("reg", [
        "query",
        root,
        "/s",
        "/v",
        "DisplayName",
      ]));
    } catch {
      // A missing hive (HKLM on a restricted machine) is normal; keep looking.
      continue;
    }

    let currentKey: string | null = null;
    for (const line of decode(stdout).split(/\r?\n/)) {
      const trimmed = line.trim();
      // Real reg.exe output uses HKEY_*; fixtures and callers may pass the
      // short HKCU/HKLM form, so accept both.
      if (/^(HKEY_|HKCU\\|HKLM\\)/i.test(trimmed)) {
        currentKey = trimmed;
        continue;
      }
      const match = line.match(VALUE_LINE);
      if (
        currentKey &&
        match?.[1]?.toLowerCase() === "displayname" &&
        /recomp\s*launcher/i.test(match[2] ?? "")
      ) {
        keys.add(currentKey);
      }
    }
  }

  const installs: RecompLauncherRegistryInstall[] = [];
  for (const key of keys) {
    let values: Record<string, string>;
    try {
      const { stdout } = await run("reg", ["query", key]);
      values = parseValues(stdout);
    } catch {
      continue;
    }
    const root = values.installlocation?.replace(/^"|"$/g, "").trim();
    if (!root) continue;
    const version = values.displayversion?.replace(/^v/i, "").trim() || null;
    installs.push({ root, version });
  }

  return installs;
};
