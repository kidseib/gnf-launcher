import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findDeepLinkArgument,
  isProtocolCommandForExecutable,
  isProtocolRegisteredToExecutable,
  isTemporaryExecutablePath,
  resolveProtocolHandlerTarget,
  stripArgumentQuotes,
} from "./protocol-registration.ts";

const windowsRoot = String.raw`C:\Users\player\AppData\Local\Temp`;
const portableExecutable = String.raw`E:\Games\GNF\GNF Launcher 1.0.0-beta.2-portable.exe`;
const extractedExecutable = String.raw`C:\Users\player\AppData\Local\Temp\2e4f9c\GNF Launcher.exe`;
const installedExecutable = String.raw`C:\Users\player\AppData\Local\Programs\gnf-launcher\GNF Launcher.exe`;
const temporaryRoots = [windowsRoot];

describe("portable deep link registration", () => {
  it("registers the portable launcher instead of the temporary extraction", () => {
    const result = resolveProtocolHandlerTarget({
      execPath: extractedExecutable,
      stableExecutablePath: portableExecutable,
      temporaryRoots,
    });

    assert.deepEqual(result, {
      target: { executablePath: portableExecutable },
      reason: "stable-executable",
    });
  });

  it("never registers a temporary extraction when no stable path is known", () => {
    const result = resolveProtocolHandlerTarget({
      execPath: extractedExecutable,
      stableExecutablePath: extractedExecutable,
      temporaryRoots,
    });

    assert.deepEqual(result, { target: null, reason: "temporary-executable" });
  });

  it("registers the installed executable when it is already stable", () => {
    const result = resolveProtocolHandlerTarget({
      execPath: installedExecutable,
      stableExecutablePath: "",
      temporaryRoots,
    });

    assert.deepEqual(result, {
      target: { executablePath: installedExecutable },
      reason: "stable-executable",
    });
  });

  it("registers a stable Linux AppImage instead of its mount point", () => {
    const result = resolveProtocolHandlerTarget({
      execPath: "/tmp/.mount_GNFabc/launcher",
      stableExecutablePath: "/home/player/Applications/GNF.AppImage",
      temporaryRoots: ["/tmp"],
    });

    assert.deepEqual(result, {
      target: { executablePath: "/home/player/Applications/GNF.AppImage" },
      reason: "stable-executable",
    });
  });

  it("treats a relative stable path as unknown and keeps the safe check", () => {
    const result = resolveProtocolHandlerTarget({
      execPath: extractedExecutable,
      stableExecutablePath: "GNF Launcher.exe",
      temporaryRoots,
    });

    assert.deepEqual(result, { target: null, reason: "temporary-executable" });
  });
});

describe("protocol handler ownership", () => {
  it("matches the handler that runs this executable with the link alone", () => {
    assert.equal(
      isProtocolCommandForExecutable(
        `"${installedExecutable}" "%1"`,
        installedExecutable
      ),
      true
    );
    assert.equal(
      isProtocolCommandForExecutable(
        `"${installedExecutable.toUpperCase()}" "%1"`,
        installedExecutable
      ),
      true
    );
  });

  it("keeps a .lnk when the protocol points at another executable or takes arguments", () => {
    assert.equal(
      isProtocolCommandForExecutable(
        `"${portableExecutable}" "%1"`,
        extractedExecutable
      ),
      false
    );
    assert.equal(
      isProtocolCommandForExecutable(
        `"${process.execPath}" "app.js" "%1"`,
        process.execPath
      ),
      false
    );
    assert.equal(
      isProtocolCommandForExecutable(null, installedExecutable),
      false
    );
    assert.equal(
      isProtocolCommandForExecutable("", installedExecutable),
      false
    );
  });

  it("reads the registered command only on Windows", async () => {
    const read = async () => `"${installedExecutable}" "%1"`;
    assert.equal(
      await isProtocolRegisteredToExecutable(
        installedExecutable,
        read,
        "win32"
      ),
      true
    );
    assert.equal(
      await isProtocolRegisteredToExecutable(
        installedExecutable,
        read,
        "linux"
      ),
      false
    );
  });
});

describe("temporary executable detection", () => {
  it("matches the temp root itself and anything below it, case-insensitively", () => {
    assert.equal(isTemporaryExecutablePath(windowsRoot, temporaryRoots), true);
    assert.equal(
      isTemporaryExecutablePath(
        String.raw`c:\users\PLAYER\appdata\local\temp\2e4f9c\GNF Launcher.exe`,
        temporaryRoots
      ),
      true
    );
  });

  it("does not reject a real folder just because it is named temp elsewhere", () => {
    assert.equal(
      isTemporaryExecutablePath(windowsRoot.replace("Temp", "Games"), [
        String.raw`D:\Temp`,
      ]),
      false
    );
    assert.equal(
      isTemporaryExecutablePath(portableExecutable, temporaryRoots),
      false
    );
  });
});

describe("deep link arguments", () => {
  it("finds the URL after the executable and ignores flags", () => {
    const url = "hydralauncher://run?shop=itch&objectId=123";
    assert.equal(
      findDeepLinkArgument([
        portableExecutable,
        "--hidden",
        "--url-server=1",
        url,
      ]),
      url
    );
  });

  it("unquotes the URL Windows passes through the shell", () => {
    const url = "hydralauncher://steam-connected?lng=en";
    assert.equal(findDeepLinkArgument([portableExecutable, `"${url}"`]), url);
    assert.equal(stripArgumentQuotes(`"${url}"`), url);
  });

  it("ignores lookalike schemes and missing arguments", () => {
    assert.equal(
      findDeepLinkArgument([
        portableExecutable,
        "hydralauncherx://run",
        "https://hydralauncher.gg",
      ]),
      undefined
    );
    assert.equal(findDeepLinkArgument([undefined, ""]), undefined);
  });
});
