import assert from "node:assert/strict";
import test from "node:test";

import { readRecompLauncherRegistryInstalls } from "./recomplauncher-external.ts";

const root = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
const key = `${root}\\{8F0D3A2C-1111-4222-8333-944455556666}`;

test("finds a custom-folder RecompLauncher install and its version", async () => {
  const calls: string[][] = [];
  const run = async (_file: string, args: string[]) => {
    calls.push(args);
    if (args[1] === root) {
      return {
        stdout: [key, "    DisplayName    REG_SZ    RecompLauncher", ""].join(
          "\r\n"
        ),
      };
    }
    if (args[1] === key) {
      return {
        stdout: [
          key,
          "    DisplayVersion    REG_SZ    0.94.0-beta.7",
          "    InstallLocation    REG_SZ    D:\\Games\\RecompLauncher",
          "",
        ].join("\r\n"),
      };
    }
    throw new Error("The system cannot find the file specified.");
  };

  const installs = await readRecompLauncherRegistryInstalls({
    run,
    platform: "win32",
  });

  assert.deepEqual(installs, [
    { root: "D:\\Games\\RecompLauncher", version: "0.94.0-beta.7" },
  ]);
  assert.ok(calls.some((args) => args.at(-1) === "DisplayName"));
});

test("ignores entries for other apps and systems that have no registry", async () => {
  const installs = await readRecompLauncherRegistryInstalls({
    run: async () => ({
      stdout: [
        "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other",
        "    DisplayName    REG_SZ    Another Launcher",
      ].join("\r\n"),
    }),
    platform: "win32",
  });
  assert.deepEqual(installs, []);

  const linux = await readRecompLauncherRegistryInstalls({
    platform: "linux",
  });
  assert.deepEqual(linux, []);
});
