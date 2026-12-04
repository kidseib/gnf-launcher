import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAppUserModelId } from "./hydra-executable-path.ts";

const portableExecutable = String.raw`E:\Games\GNF\GNF Launcher 1.0.0-beta.2-portable.exe`;

describe("taskbar identity", () => {
  it("uses the portable launcher path so a pinned shortcut groups with it", () => {
    assert.equal(
      getAppUserModelId({
        isPortable: true,
        appId: "gg.hydra.moreintegrations",
        stableExecutablePath: portableExecutable,
      }),
      portableExecutable
    );
  });

  it("keeps the app id for an installed build", () => {
    assert.equal(
      getAppUserModelId({
        isPortable: false,
        appId: "gg.hydra.moreintegrations",
      }),
      "gg.hydra.moreintegrations"
    );
  });

  it("keeps the app id when a portable path is unknown", () => {
    assert.equal(
      getAppUserModelId({
        isPortable: true,
        appId: "gg.hydra.moreintegrations",
      }),
      "gg.hydra.moreintegrations"
    );
  });
});
