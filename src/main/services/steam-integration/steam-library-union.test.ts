import assert from "node:assert/strict";
import test from "node:test";

import type { Game } from "@types";

import { mergeLocalSteamLibraryWithStored } from "./steam-library-union.js";

const game = (overrides: Partial<Game>): Game =>
  ({
    shop: "steam",
    objectId: "400",
    title: "Portal",
    playTimeInMilliseconds: 0,
    lastTimePlayed: null,
    isDeleted: false,
    hasActiveSteamImport: true,
    ...overrides,
  }) as Game;

test("an uninstalled import survives a local-only read", () => {
  const merged = mergeLocalSteamLibraryWithStored(
    [
      {
        steamAppId: "620",
        name: "Portal 2",
        playTimeInSeconds: 60,
        lastPlayedAt: null,
      },
    ],
    [
      game({ objectId: "620", title: "Portal 2" }),
      game({
        objectId: "400",
        title: "Portal",
        playTimeInMilliseconds: 3_600_000,
        lastTimePlayed: new Date("2026-01-02T03:04:05.000Z"),
      }),
    ]
  );

  assert.deepEqual(
    merged.map((entry) => entry.steamAppId),
    ["620", "400"]
  );
  const portal = merged.find((entry) => entry.steamAppId === "400");
  assert.equal(portal?.name, "Portal");
  assert.equal(portal?.playTimeInSeconds, 3_600);
  assert.equal(portal?.lastPlayedAt, "2026-01-02T03:04:05.000Z");
});

test("the local read wins for a game present in both", () => {
  const merged = mergeLocalSteamLibraryWithStored(
    [
      {
        steamAppId: "400",
        name: "Portal",
        playTimeInSeconds: 120,
        lastPlayedAt: null,
      },
    ],
    [game({ playTimeInMilliseconds: 999_000 })]
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].playTimeInSeconds, 120);
});

test("deleted, removed and other-shop records are not resurrected", () => {
  const merged = mergeLocalSteamLibraryWithStored(
    [],
    [
      game({ objectId: "400", isDeleted: true }),
      game({ objectId: "401", hasActiveSteamImport: false }),
      game({ shop: "custom", objectId: "recomplauncher-x" }),
      game({ shop: "epic", objectId: "epic-id" }),
    ]
  );

  assert.deepEqual(merged, []);
});

test("no stored imports returns the local array untouched", () => {
  const local = [
    {
      steamAppId: "620",
      name: "Portal 2",
      playTimeInSeconds: 0,
      lastPlayedAt: null,
    },
  ];
  assert.equal(mergeLocalSteamLibraryWithStored(local, []), local);
});
