import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Game } from "@types";
import {
  belongsToLibraryCollection,
  isLocalOnlyLibraryShop,
  resetAccountScopedGameState,
  resolveLocalVisibilityChange,
  shouldSyncLibraryPreferenceToAccount,
} from "./game-visibility.ts";

describe("account game visibility", () => {
  it("puts hidden games only in the private collection", () => {
    const normal = { isDeleted: false, isConcealed: false };
    const hidden = { isDeleted: false, isConcealed: true };
    const deleted = { isDeleted: true, isConcealed: true };

    assert.equal(belongsToLibraryCollection(normal, "visible"), true);
    assert.equal(belongsToLibraryCollection(normal, "hidden"), false);
    assert.equal(belongsToLibraryCollection(hidden, "visible"), false);
    assert.equal(belongsToLibraryCollection(hidden, "hidden"), true);
    assert.equal(belongsToLibraryCollection(deleted, "hidden"), false);
  });

  it("clears one account's flags before another account syncs", () => {
    const game = {
      shop: "steam",
      objectId: "400",
      remoteId: "old-account-game",
      isHiddenFromOthers: true,
      isConcealed: true,
      isDeleted: false,
      title: "Portal",
      playTimeInMilliseconds: 3600,
    } as Game;

    assert.deepEqual(resetAccountScopedGameState(game), {
      ...game,
      remoteId: null,
      isHiddenFromOthers: false,
      isConcealed: false,
    });
  });

  it("keeps local-only game visibility across accounts", () => {
    for (const shop of ["custom", "itch", "launchbox"] as const) {
      const game = {
        shop,
        objectId: "local-game",
        remoteId: null,
        isHiddenFromOthers: true,
        isConcealed: true,
        isDeleted: false,
        title: "Local game",
        playTimeInMilliseconds: 0,
      } as Game;

      const reset = resetAccountScopedGameState(game);
      assert.equal(reset.isConcealed, true, shop);
      assert.equal(reset.isHiddenFromOthers, true, shop);
    }
  });
});

describe("local visibility actions", () => {
  it("hides an imported game in the library when the menu hides it", () => {
    assert.deepEqual(
      resolveLocalVisibilityChange(
        { isHiddenFromOthers: false, isConcealed: false },
        "itch",
        "isHiddenFromOthers",
        true
      ),
      { isHiddenFromOthers: false, isConcealed: true }
    );
  });

  it("keeps profile hiding separate for official stores", () => {
    assert.deepEqual(
      resolveLocalVisibilityChange(
        { isHiddenFromOthers: false, isConcealed: false },
        "steam",
        "isHiddenFromOthers",
        true
      ),
      { isHiddenFromOthers: true, isConcealed: false }
    );
  });

  it("conceals and restores local-only games through the same flag", () => {
    assert.deepEqual(
      resolveLocalVisibilityChange(
        { isHiddenFromOthers: false, isConcealed: true },
        "launchbox",
        "isConcealed",
        false
      ),
      { isHiddenFromOthers: false, isConcealed: false }
    );
  });
});

describe("library preference ownership", () => {
  it("treats imported providers as local-only", () => {
    for (const shop of ["itch", "custom", "launchbox"] as const) {
      assert.equal(isLocalOnlyLibraryShop(shop), true, shop);
      assert.equal(
        shouldSyncLibraryPreferenceToAccount(shop, true),
        false,
        shop
      );
    }

    assert.equal(isLocalOnlyLibraryShop("steam"), false);
    assert.equal(isLocalOnlyLibraryShop("epic"), false);
  });

  it("only syncs official stores while signed in", () => {
    assert.equal(shouldSyncLibraryPreferenceToAccount("steam", true), true);
    assert.equal(shouldSyncLibraryPreferenceToAccount("epic", true), true);
    assert.equal(shouldSyncLibraryPreferenceToAccount("steam", false), false);
    assert.equal(shouldSyncLibraryPreferenceToAccount("epic", false), false);
  });
});
