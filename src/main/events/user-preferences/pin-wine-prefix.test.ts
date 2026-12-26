import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

// @ts-ignore The Node ESM test runner requires the source extension.
import { getPinnedWinePrefixPath } from "./pin-wine-prefix.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import { epicLinuxPrefixKey } from "../../services/epic/linux-runtime-protocol.ts";

const owner = {
  environment: "production",
  userId: "user",
  epicAccountId: "account",
};

test("a new default folder pins each game to the prefix it already uses", () => {
  const defaultPrefixPath = "/prefixes";

  assert.equal(
    getPinnedWinePrefixPath(
      {
        shop: "steam",
        objectId: "10",
        executablePath: "/games/a.exe",
      },
      defaultPrefixPath
    ),
    path.join(defaultPrefixPath, "10")
  );

  assert.equal(
    getPinnedWinePrefixPath(
      {
        shop: "epic",
        objectId: "managed",
        executablePath: "/games/b.exe",
        epicInstallation: { owner, artifactId: "Art", platform: "Windows" },
      },
      defaultPrefixPath
    ),
    path.join(defaultPrefixPath, "epic", epicLinuxPrefixKey(owner, "Art"))
  );

  // A user-picked executable on Epic launches like any other game.
  assert.equal(
    getPinnedWinePrefixPath(
      {
        shop: "epic",
        objectId: "picked",
        executablePath: "/games/c.exe",
      },
      defaultPrefixPath
    ),
    path.join(defaultPrefixPath, "picked")
  );
});

test("games with their own prefix or no Windows executable are left alone", () => {
  assert.equal(
    getPinnedWinePrefixPath(
      {
        shop: "epic",
        objectId: "own",
        executablePath: "/games/d.exe",
        winePrefixPath: "/mine",
        epicInstallation: { owner, artifactId: "Own", platform: "Windows" },
      },
      "/prefixes"
    ),
    null
  );
  assert.equal(
    getPinnedWinePrefixPath(
      {
        shop: "steam",
        objectId: "linux",
        executablePath: "/games/run.sh",
      },
      "/prefixes"
    ),
    null
  );
  assert.equal(
    getPinnedWinePrefixPath(
      {
        shop: "steam",
        objectId: "none",
        executablePath: null,
      },
      "/prefixes"
    ),
    null
  );
});
