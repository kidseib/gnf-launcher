import assert from "node:assert/strict";
import test from "node:test";

import {
  ProviderCancelledError,
  type ProviderProgress,
} from "../providers/provider-contract.js";
import { createItchProvider, type ItchButlerApi } from "./itch-provider.js";
import type { ItchCaveInfo, ItchOwnedGame } from "./butler-messages.js";

const owned = (id: number, title: string): ItchOwnedGame => ({
  id,
  title,
  coverUrl: `https://example.test/${id}.png`,
});

const cave = (
  gameId: number,
  overrides: Partial<ItchCaveInfo> = {}
): ItchCaveInfo => ({
  caveId: `cave-${gameId}`,
  gameId,
  installFolder: `/games/game-${gameId}`,
  installedSizeInBytes: 1024,
  ...overrides,
});

const createFakeApi = (options: {
  pages: ItchOwnedGame[][];
  caves?: ItchCaveInfo[];
  failCaves?: boolean;
  updates?: string[];
}): { api: ItchButlerApi; calls: string[] } => {
  const calls: string[] = [];
  let page = 0;

  const api: ItchButlerApi = {
    async loginWithApiKey(apiKey) {
      calls.push(`login:${apiKey}`);
      return { profileId: 7 };
    },
    async fetchOwnedKeys(input) {
      calls.push(`owned:${input.cursor ?? "start"}`);
      const items = options.pages[page] ?? [];
      page += 1;
      return {
        items,
        nextCursor: page < options.pages.length ? `cursor-${page}` : null,
      };
    },
    async fetchCaves() {
      calls.push("caves");
      if (options.failCaves) throw new Error("butler-caves-failed");
      return options.caves ?? [];
    },
    async checkUpdates(caveIds) {
      calls.push(`updates:${caveIds.join(",")}`);
      return options.updates ?? [];
    },
  };

  return { api, calls };
};

test("enumerates every page and attaches install state to owned games", async () => {
  const { api, calls } = createFakeApi({
    pages: [
      [owned(1, "Overland"), owned(2, "Celeste")],
      [owned(3, "A Short Hike")],
    ],
    caves: [cave(1)],
    updates: ["cave-1"],
  });

  const provider = createItchProvider({
    api,
    apiKey: "secret-key",
    resolveExecutable: async ({ installFolder }) =>
      `${installFolder}/Overland.exe`,
  });

  const progress: ProviderProgress[] = [];
  const games = await provider.enumerate({
    signal: new AbortController().signal,
    onProgress: (entry) => progress.push(entry),
  });

  assert.equal(provider.id, "itch");
  assert.equal(provider.shop, "itch");
  assert.deepEqual(
    games.map((game) => game.objectId),
    ["1", "2", "3"]
  );
  assert.deepEqual(calls, [
    "login:secret-key",
    "owned:start",
    "owned:cursor-1",
    "caves",
    "updates:cave-1",
  ]);

  const installed = games[0];
  assert.ok(installed);
  assert.equal(installed.executablePath, "/games/game-1/Overland.exe");
  assert.equal(installed.installFolder, "/games/game-1");
  assert.equal(installed.installedSizeInBytes, 1024);
  assert.equal(installed.installRecordId, "cave-1");
  assert.equal(installed.updateAvailable, true);
  assert.equal(installed.iconUrl, "https://example.test/1.png");

  const notInstalled = games[1];
  assert.ok(notInstalled);
  assert.equal(notInstalled.executablePath, null);
  assert.equal(notInstalled.installFolder, null);
  assert.equal(notInstalled.updateAvailable, false);

  assert.deepEqual(
    progress.map((entry) => entry.phase),
    [
      "authenticating",
      "enumerating",
      "enumerating",
      // Initial zero-progress report, then one per enumerated game.
      "resolving-installs",
      "resolving-installs",
      "resolving-installs",
      "resolving-installs",
      "finalizing",
    ]
  );
  assert.equal(progress.at(-1)?.processed, 3);
});

test("a broken install-state read degrades to library-only data with a warning", async () => {
  const { api } = createFakeApi({
    pages: [[owned(1, "Overland")]],
    failCaves: true,
  });
  const warnings: string[] = [];

  const provider = createItchProvider({
    api,
    apiKey: "key",
    onWarning: (message) => warnings.push(message),
  });

  const games = await provider.enumerate({
    signal: new AbortController().signal,
  });

  assert.equal(games.length, 1);
  assert.equal(games[0]?.executablePath, null);
  assert.equal(games[0]?.installFolder, null);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /install state/);
});

test("cancellation interrupts pagination with a typed error", async () => {
  const { api, calls } = createFakeApi({
    pages: [[owned(1, "One")], [owned(2, "Two")], [owned(3, "Three")]],
  });
  const controller = new AbortController();

  const provider = createItchProvider({ api, apiKey: "key" });

  await assert.rejects(
    provider.enumerate({
      signal: controller.signal,
      onProgress: (progress) => {
        if (progress.phase === "enumerating") controller.abort();
      },
    }),
    ProviderCancelledError
  );

  // Aborted after the first page: the second page must never be requested.
  assert.deepEqual(calls, ["login:key", "owned:start"]);
});

test("login failures propagate instead of reporting an empty import", async () => {
  const { api } = createFakeApi({ pages: [] });
  const provider = createItchProvider({
    api: {
      ...api,
      async loginWithApiKey() {
        throw new Error("itch-login-rejected");
      },
    },
    apiKey: "key",
  });

  await assert.rejects(
    provider.enumerate({ signal: new AbortController().signal }),
    /itch-login-rejected/
  );
});

test("a repeated pagination cursor cannot loop forever", async () => {
  const provider = createItchProvider({
    apiKey: "key",
    api: {
      async loginWithApiKey() {
        return { profileId: 1 };
      },
      async fetchOwnedKeys() {
        return { items: [owned(1, "One")], nextCursor: "same" };
      },
      async fetchCaves() {
        return [];
      },
      async checkUpdates() {
        return [];
      },
    },
  });

  await assert.rejects(
    provider.enumerate({ signal: new AbortController().signal }),
    /itch-pagination-loop/
  );
});
