import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, it } from "node:test";
import { BinaryWriter, WireType } from "@bufbuild/protobuf/wire";

// The Node ESM test runner requires the source extensions.
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamErrors from "./steam-sync-errors.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamWebApi from "./steam-web-api.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamSource from "./steam-sync-source.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamPayload from "./steam-source-payload.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamRetry from "./steam-source-retry.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamFamily from "./steam-family-library.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamSnapshot from "./steam-sync-snapshot.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamUnion from "./steam-library-union.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamLocal from "./steam-local-source.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import * as steamAchievements from "./steam-community-achievements.ts";

const linkedSteamId64 = "76561198000000001";

type OwnedGame = { appid: number; name: string; minutes: number };

type Fixture = {
  ownedGames?: OwnedGame[];
  /** HTTP status the Store page answers with, instead of a protobuf body. */
  storeStatus?: number;
  /** No Store session at all: the hidden page is never opened. */
  noStoreSession?: boolean;
  signedOutLocal?: boolean;
  noLocalInstall?: boolean;
  storedGames?: unknown[];
  localGames?: { steamAppId: string; name: string; minutes: number }[];
};

const storeResponse = (writer: BinaryWriter) =>
  new Response(writer.finish(), {
    headers: {
      "content-type": "application/octet-stream",
      "x-eresult": "1",
    },
  });

const ownedGamesMessage = (games: OwnedGame[]) => {
  const writer = new BinaryWriter()
    .tag(1, WireType.Varint)
    .uint32(games.length);

  for (const game of games) {
    const entry = new BinaryWriter()
      .tag(1, WireType.Varint)
      .int32(game.appid)
      .tag(2, WireType.LengthDelimited)
      .string(game.name)
      .tag(4, WireType.Varint)
      .int32(game.minutes);
    writer.tag(2, WireType.LengthDelimited).bytes(entry.finish());
  }

  return storeResponse(writer);
};

/**
 * Steam's Store page answers every endpoint this sync uses. The payloads are
 * real protobuf bodies, decoded by the real `steam-web-api` client, so the
 * test fails if the request or the response shape drifts.
 */
const storeSession = (fixture: Fixture) => ({
  steamId64: linkedSteamId64,
  request: async (url: URL) => {
    if (fixture.storeStatus) {
      return new Response(null, { status: fixture.storeStatus });
    }

    if (url.pathname === "/um/Player/GetOwnedGames/") {
      return ownedGamesMessage(fixture.ownedGames ?? []);
    }

    return storeResponse(new BinaryWriter());
  },
});

const localSignedIn = (fixture: Fixture) => ({
  kind: "signed-in" as const,
  steamDir: "C:/Program Files (x86)/Steam",
  session: { steamId64: linkedSteamId64, matchesLinked: true },
  accounts: [linkedSteamId64],
  playtimeAvailable: true,
  playtime: new Map(
    (fixture.localGames ?? []).map((game) => [
      game.steamAppId,
      { minutes: game.minutes, lastPlayedAt: null },
    ])
  ),
  games: (fixture.localGames ?? []).map((game) => ({
    steamAppId: game.steamAppId,
    name: game.name,
    installed: true,
  })),
});

const storedSteamImport = (objectId: string, title: string) => ({
  shop: "steam",
  objectId,
  title,
  playTimeInMilliseconds: 60_000,
  lastTimePlayed: null,
  isDeleted: false,
  hasActiveSteamImport: true,
});

const connectedStatus = {
  connected: true,
  snapshotPreserved: false,
  steamId64: linkedSteamId64,
  username: "tester",
  avatarUrl: null,
  connectedAt: "2026-12-01T00:00:00.000Z",
  disconnectedAt: null,
  lastSyncedAt: null,
  latestSyncRun: null,
};

async function runSync(fixture: Fixture) {
  const events: { name: string; payload?: unknown }[] = [];
  const published: { games: { steamAppId: string }[] }[] = [];
  const state = { storeSessions: 0 };

  const modules: Record<string, unknown> = {
    "@main/level": {
      db: { put: async () => {}, del: async () => {} },
      gamesSublevel: {
        iterator: () => ({
          all: async () =>
            (fixture.storedGames ?? []).map((game, index) => [index, game]),
        }),
      },
      levelKeys: {
        steamSyncRun: "steam-sync-run",
        game: (shop: string, objectId: string) => `${shop}:${objectId}`,
      },
    },
    "@shared": {
      isSteamReconnectRequired: (message?: string) =>
        message === "steam-session-required" ||
        message === "steam-account-mismatch",
    },
    "../game-record-updater": { updateGameRecord: async () => {} },
    "../hydra-api": {
      HydraApi: {
        get: async () => connectedStatus,
        post: async (path: string) =>
          path.endsWith("/sync") ? { syncRunId: "run-1" } : {},
        put: async (_path: string, body: unknown) => {
          published.push(body as { games: { steamAppId: string }[] });
        },
      },
    },
    "../library-sync": { mergeWithRemoteGames: async () => {} },
    "../logger": { steamSyncLogger: { log: () => {}, error: () => {} } },
    "../window-manager": {
      WindowManager: {
        sendToAppWindows: (name: string, payload?: unknown) =>
          events.push({ name, payload }),
      },
    },
    "./link-imported-steam-executables": {
      linkImportedSteamGameExecutables: async () => ({
        linked: [],
        cleared: 0,
        changed: () => false,
      }),
    },
    "./steam-install-watcher": { watchSteamLibraries: () => {} },
    "../steam": { getSteamLocation: async () => null },
    "../achievements/achievement-watcher-manager": {
      AchievementWatcherManager: {
        runBatch: async (task: () => Promise<unknown>) => task(),
      },
    },
    "../achievements/achievement-memory-store": {
      AchievementMemoryStore: { get: () => undefined, set: () => {} },
      mergePersistedAchievementTotals: (game: unknown) => game,
      withSteamAchievementCatalogue: (current: unknown) => current,
    },
    "../achievements/merge-unlocked-achievements": {
      mergeUnlockedAchievementLists: (...lists: unknown[][]) => lists.flat(),
    },
    "../achievements/unlocked-achievements-cache": {
      UnlockedAchievementsCache: { invalidate: () => {} },
    },
    "./steam-source-payload": steamPayload,
    "./steam-source-retry": steamRetry,
    "./steam-sync-errors": steamErrors,
    "./steam-web-api": steamWebApi,
    "./steam-sync-source": steamSource,
    "./steam-community-achievements": steamAchievements,
    "./steam-family-library": steamFamily,
    "./steam-sync-snapshot": steamSnapshot,
    "./steam-library-union": steamUnion,
    "./steam-local-source": {
      ...steamLocal,
      readLocalSteamSource: async () => {
        if (fixture.noLocalInstall) return { kind: "no-installation" };
        return fixture.signedOutLocal
          ? { kind: "signed-out", steamDir: "C:/Steam" }
          : localSignedIn(fixture);
      },
    },
    "./steam-store-session": {
      hasSteamStoreSessionCookie: async () => !fixture.noStoreSession,
      withSteamStoreSession: async (
        _signal: AbortSignal,
        run: (session: unknown) => Promise<unknown>
      ) => {
        if (fixture.noStoreSession) {
          throw new steamErrors.SteamSessionRequiredError();
        }
        state.storeSessions += 1;
        return run(storeSession(fixture));
      },
      // Achievements are decoration: a logged-out Community session means the
      // sync publishes the library and skips them.
      readSteamCommunitySession: async () => ({
        login: { status: "logged-out" },
        fetch,
        timeZoneOffsetSeconds: 0,
      }),
    },
  };

  const module: { steamSyncOrchestrator?: unknown } = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        new URL("./steam-sync-orchestrator.ts", import.meta.url),
        "utf8"
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }
    ).outputText,
    {
      exports: module,
      require: (name: string) =>
        modules[name] ?? assert.fail(`Unexpected dependency ${name}`),
      AbortController,
      Response,
      Date,
      Math,
      process,
      console,
    }
  );

  const orchestrator = module.steamSyncOrchestrator as {
    start: (origin?: string) => Promise<unknown>;
    waitForCurrentRun: () => Promise<void>;
  };

  await orchestrator.start("manual");
  await orchestrator.waitForCurrentRun();

  const finished = events.filter(
    (event) => event.name === "on-steam-sync-finished"
  );

  return {
    storeSessions: state.storeSessions,
    published,
    snapshotGames: published.flatMap((chunk) => chunk.games),
    finished: finished.at(-1)?.payload as
      | {
          ok: true;
          librarySource?: "web" | "local";
          gamesImported?: number;
        }
      | { ok: false; message: string }
      | undefined,
  };
}

describe("Steam sync orchestrator — GNF's Store session", () => {
  it("publishes the account library from one Store session", async () => {
    const run = await runSync({
      ownedGames: [
        { appid: 620, name: "Portal 2", minutes: 90 },
        { appid: 400, name: "Portal", minutes: 30 },
      ],
      // A local read that would answer with the wrong library: the Store
      // session must win and Steam's files must not be consulted.
      localGames: [{ steamAppId: "730", name: "Counter-Strike 2", minutes: 5 }],
    });

    assert.equal(run.storeSessions, 1);
    assert.deepEqual(
      run.snapshotGames.map((game) => game.steamAppId),
      ["620", "400"]
    );
    // The payload is built inside the vm realm, so its fields are compared
    // one by one rather than through a cross-realm deep equal.
    assert.equal(run.finished?.ok, true);
    assert.equal(
      (run.finished as { librarySource?: string }).librarySource,
      "web"
    );
    assert.equal((run.finished as { gamesImported?: number }).gamesImported, 2);
    assert.equal((run.finished as { origin?: string }).origin, "manual");
  });

  it("falls back to Steam's files when the Store refuses the library", async () => {
    const run = await runSync({
      storeStatus: 401,
      localGames: [
        { steamAppId: "620", name: "Portal 2", minutes: 5 },
        { steamAppId: "400", name: "Portal", minutes: 3 },
      ],
      storedGames: [storedSteamImport("730", "Counter-Strike 2")],
    });

    assert.equal(run.storeSessions, 1);
    // The local read only knows this PC's manifests, so GNF's stored Steam
    // imports are published alongside them instead of being dropped.
    assert.deepEqual(run.snapshotGames.map((game) => game.steamAppId).sort(), [
      "400",
      "620",
      "730",
    ]);
    assert.equal(run.finished?.ok, true);
    assert.equal(
      (run.finished as { librarySource?: string }).librarySource,
      "local"
    );
    // The installed games Steam's files know about, not the union published
    // alongside them.
    assert.equal((run.finished as { gamesImported?: number }).gamesImported, 2);
  });

  it("fails with the local reason when neither source has a library", async () => {
    const run = await runSync({ signedOutLocal: true, noStoreSession: true });

    assert.equal(run.storeSessions, 0);
    assert.equal(run.published.length, 0);
    assert.equal(run.finished?.ok, false);
    assert.equal(
      (run.finished as { message?: string }).message,
      "steam-signed-out"
    );
  });

  it("asks for a Steam sign-in when the session is refused and nothing local exists", async () => {
    const run = await runSync({ storeStatus: 401, noLocalInstall: true });

    assert.equal(run.storeSessions, 1);
    assert.equal(run.published.length, 0);
    assert.equal(run.finished?.ok, false);
    // 401 is the one refusal that is about the session itself, so the card
    // must offer a reconnect rather than a raw HTTP code.
    assert.equal(
      (run.finished as { message?: string }).message,
      "steam-session-required"
    );
  });

  it("never opens the hidden Store page when GNF holds no sign-in", async () => {
    const run = await runSync({
      noStoreSession: true,
      localGames: [{ steamAppId: "620", name: "Portal 2", minutes: 5 }],
    });

    assert.equal(run.storeSessions, 0);
    assert.equal(run.finished?.ok, true);
    assert.equal(
      (run.finished as { librarySource?: string } | undefined)?.librarySource,
      "local"
    );
  });
});
