import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BinaryWriter, WireType } from "@bufbuild/protobuf/wire";

// @ts-ignore The Node ESM test runner requires the source extension.
import {
  SteamWebApiHttpError,
  fetchSteamOwnedGames,
  type SteamStoreSession,
} from "./steam-web-api.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import { parseSteamSourceLibrary } from "./steam-source-payload.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import {
  collectSteamGamePayload,
  collectSteamSnapshotSource,
  resolveSteamSyncSources,
  type SteamStoreSessionRunner,
  type SteamSyncSources,
} from "./steam-sync-source.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import {
  SteamAccountMismatchError,
  SteamLocalLibraryError,
  SteamPrivateProfileError,
  SteamSessionRequiredError,
} from "./steam-sync-errors.ts";
// @ts-ignore The Node ESM test runner requires the source extension.
import type { LocalSteamOutcome } from "./steam-local-source.ts";

const linkedSteamId64 = "76561198000000001";
const otherSteamId64 = "76561198000000002";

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
} as const;

const localSignedIn = ({
  steamId64 = linkedSteamId64,
  matchesLinked = true,
}: {
  steamId64?: string;
  matchesLinked?: boolean;
} = {}): LocalSteamOutcome => ({
  kind: "signed-in",
  steamDir: "C:/Program Files (x86)/Steam",
  session: { steamId64, matchesLinked },
  accounts: [steamId64],
  playtimeAvailable: true,
  playtime: new Map(),
  games: [],
});

const storeResponse = (writer: BinaryWriter, result = "1") =>
  new Response(writer.finish(), {
    headers: {
      "content-type": "application/octet-stream",
      "x-eresult": result,
    },
  });

const ownedGamesResponse = (
  games: { appid: number; name: string; minutes: number; lastPlayed?: number }[]
) => {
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

    if (game.lastPlayed !== undefined) {
      entry.tag(11, WireType.Varint).uint32(game.lastPlayed);
    }

    writer.tag(2, WireType.LengthDelimited).bytes(entry.finish());
  }

  return storeResponse(writer);
};

const storeSession = (
  request: SteamStoreSession["request"],
  steamId64 = linkedSteamId64
): SteamStoreSession => ({ steamId64, request });

const runnerFor =
  (session: SteamStoreSession): SteamStoreSessionRunner =>
  (run) =>
    run(session);

const collectionLog = { log: () => {} };

describe("resolveSteamSyncSources", () => {
  it("requires the linked account before anything is read", async () => {
    let read = false;
    await assert.rejects(
      resolveSteamSyncSources({
        status: { connected: false, snapshotPreserved: false },
        readLocal: async () => {
          read = true;
          return localSignedIn();
        },
        hasStoreSession: async () => true,
        withStoreSession: async (run) =>
          run(storeSession(async () => new Response())),
        log: () => {},
      }),
      SteamSessionRequiredError
    );
    assert.equal(read, false);
  });

  it("opens GNF's Store session for the linked account", async () => {
    let opened = 0;
    const sources = await resolveSteamSyncSources({
      status: connectedStatus,
      readLocal: async () => localSignedIn(),
      hasStoreSession: async () => true,
      withStoreSession: async (run) => {
        opened += 1;
        return run(storeSession(async () => new Response()));
      },
      log: () => {},
    });

    assert.equal(opened, 0, "the hidden page opens only when it is used");
    assert.notEqual(sources.store, null);
    const seen = await sources.store!((session) => {
      opened += 1;
      return Promise.resolve(session.steamId64);
    });
    assert.equal(opened, 2);
    assert.equal(seen, linkedSteamId64);
    assert.equal(sources.linkedSteamId64, linkedSteamId64);
  });

  it("treats a Store session that belongs to another account as unusable", async () => {
    const sources = await resolveSteamSyncSources({
      status: connectedStatus,
      readLocal: async () => localSignedIn(),
      hasStoreSession: async () => true,
      withStoreSession: async (run) =>
        run(storeSession(async () => new Response(), otherSteamId64)),
      log: () => {},
    });

    await assert.rejects(
      sources.store!(() => Promise.resolve("unreachable")),
      SteamAccountMismatchError
    );
  });

  it("never opens the hidden Store page when GNF holds no sign-in", async () => {
    let page = false;
    const sources = await resolveSteamSyncSources({
      status: connectedStatus,
      readLocal: async () => localSignedIn(),
      hasStoreSession: async () => false,
      withStoreSession: async (run) => {
        page = true;
        return run(storeSession(async () => new Response()));
      },
      log: () => {},
    });

    assert.equal(sources.store, null);
    assert.equal(page, false);
    assert.equal(sources.local.kind, "signed-in");
  });

  it("refuses a local account that is not the linked one without a Store session", async () => {
    await assert.rejects(
      resolveSteamSyncSources({
        status: connectedStatus,
        readLocal: async () =>
          localSignedIn({ steamId64: otherSteamId64, matchesLinked: false }),
        hasStoreSession: async () => false,
        withStoreSession: async (run) =>
          run(storeSession(async () => new Response())),
        log: () => {},
      }),
      SteamAccountMismatchError
    );
  });
});

describe("collectSteamSnapshotSource — GNF's own Store session", () => {
  it("publishes the account library read through the Store session", async () => {
    let localRead = false;
    const source = await collectSteamSnapshotSource({
      sources: {
        linkedSteamId64,
        local: localSignedIn(),
        store: runnerFor(
          storeSession(async () =>
            ownedGamesResponse([
              {
                appid: 620,
                name: "Portal 2",
                minutes: 90,
                lastPlayed: 1700000000,
              },
              { appid: 400, name: "Portal", minutes: 30 },
            ])
          )
        ),
      },
      signal: new AbortController().signal,
      readStore: async (session) => ({
        games: parseSteamSourceLibrary(await fetchSteamOwnedGames(session)),
        achievements: new Map([
          ["620", [{ name: "WAKE_UP", unlocked: true, unlockTime: null }]],
        ]),
      }),
      readLocal: async () => {
        localRead = true;
        return { games: [], importedGames: 0 };
      },
      ...collectionLog,
    });

    assert.equal(source.source, "web");
    assert.equal(source.importedGames, 2);
    assert.deepEqual(
      source.games.map((game) => [
        game.steamAppId,
        game.name,
        game.playTimeInSeconds,
      ]),
      [
        ["620", "Portal 2", 5400],
        ["400", "Portal", 1800],
      ]
    );
    assert.deepEqual(source.achievements?.get("620"), [
      { name: "WAKE_UP", unlocked: true, unlockTime: null },
    ]);
    assert.equal(
      localRead,
      false,
      "a working session never reads Steam's files"
    );
  });

  it("falls back to Steam's files when the session is expired", async () => {
    const messages: string[] = [];
    const source = await collectSteamSnapshotSource({
      sources: {
        linkedSteamId64,
        local: localSignedIn(),
        store: async () => {
          throw new SteamSessionRequiredError();
        },
      },
      signal: new AbortController().signal,
      readStore: async () => assert.fail("the session never opened"),
      readLocal: async () => ({
        games: [
          {
            steamAppId: "620",
            name: "Portal 2",
            playTimeInSeconds: 60,
            lastPlayedAt: null,
          },
        ],
        importedGames: 1,
      }),
      log: (message) => messages.push(message),
    });

    assert.equal(source.source, "local");
    assert.equal(source.importedGames, 1);
    assert.equal(source.games.length, 1);
    assert.equal(source.achievements, null);
    assert.match(messages.join("\n"), /could not answer/);
  });

  it("falls back when Steam refuses the owned-games request with 401", async () => {
    const source = await collectSteamSnapshotSource({
      sources: {
        linkedSteamId64,
        local: localSignedIn(),
        store: runnerFor(
          storeSession(async () => new Response(null, { status: 200 }))
        ),
      },
      signal: new AbortController().signal,
      readStore: async () => {
        throw new SteamWebApiHttpError(401);
      },
      readLocal: async () => ({ games: [], importedGames: 0 }),
      ...collectionLog,
    });

    assert.equal(source.source, "local");
  });

  it("falls back when Steam answers as a private profile", async () => {
    const source = await collectSteamSnapshotSource({
      sources: {
        linkedSteamId64,
        local: localSignedIn(),
        store: runnerFor(storeSession(async () => new Response())),
      },
      signal: new AbortController().signal,
      readStore: async () => {
        throw new SteamPrivateProfileError();
      },
      readLocal: async () => ({ games: [], importedGames: 0 }),
      ...collectionLog,
    });

    assert.equal(source.source, "local");
  });

  it("treats an empty Store library as no answer instead of publishing it", async () => {
    const source = await collectSteamSnapshotSource({
      sources: {
        linkedSteamId64,
        local: localSignedIn(),
        store: runnerFor(storeSession(async () => ownedGamesResponse([]))),
      },
      signal: new AbortController().signal,
      readStore: async (session) => ({
        games: parseSteamSourceLibrary(await fetchSteamOwnedGames(session)),
        achievements: null,
      }),
      readLocal: async () => ({ games: [], importedGames: 0 }),
      ...collectionLog,
    });

    assert.equal(source.source, "local");
  });

  it("fails the sync when the owned-games fetch breaks, keeping stored games", async () => {
    let localRead = false;
    await assert.rejects(
      collectSteamSnapshotSource({
        sources: {
          linkedSteamId64,
          local: localSignedIn(),
          store: runnerFor(storeSession(async () => new Response())),
        },
        signal: new AbortController().signal,
        readStore: async () => {
          throw new SteamWebApiHttpError(500);
        },
        readLocal: async () => {
          localRead = true;
          return { games: [], importedGames: 0 };
        },
        ...collectionLog,
      }),
      (error: unknown) =>
        error instanceof SteamWebApiHttpError && error.status === 500
    );
    assert.equal(localRead, false, "a broken request is not an empty library");
  });

  it("fails the sync on a rate limit instead of falling back", async () => {
    // Steam answering "later" says nothing about the account's library, so the
    // stored one has to survive: publishing this PC's installs would look like
    // every uninstalled game was removed.
    let localRead = false;
    await assert.rejects(
      collectSteamSnapshotSource({
        sources: {
          linkedSteamId64,
          local: localSignedIn(),
          store: runnerFor(storeSession(async () => new Response())),
        },
        signal: new AbortController().signal,
        readStore: async () => {
          throw new SteamWebApiHttpError(429);
        },
        readLocal: async () => {
          localRead = true;
          return { games: [], importedGames: 0 };
        },
        ...collectionLog,
      }),
      (error: unknown) =>
        error instanceof SteamWebApiHttpError && error.status === 429
    );
    assert.equal(localRead, false, "a rate limit is not an empty library");
  });

  it("keeps the refusal when Steam is not installed to fall back to", async () => {
    await assert.rejects(
      collectSteamSnapshotSource({
        sources: {
          linkedSteamId64,
          local: { kind: "no-installation" },
          store: runnerFor(storeSession(async () => new Response())),
        },
        signal: new AbortController().signal,
        readStore: async () => {
          throw new SteamPrivateProfileError();
        },
        readLocal: async () => {
          throw new SteamLocalLibraryError("no-steam-installation");
        },
        ...collectionLog,
      }),
      SteamPrivateProfileError
    );
  });

  it("keeps a private-profile refusal when the local library answers empty", async () => {
    // Both answers are unusable, and "library empty" would send the user to the
    // wrong fix: the account's profile is the thing that needs changing.
    await assert.rejects(
      collectSteamSnapshotSource({
        sources: {
          linkedSteamId64,
          local: localSignedIn(),
          store: runnerFor(storeSession(async () => new Response())),
        },
        signal: new AbortController().signal,
        readStore: async () => {
          throw new SteamPrivateProfileError();
        },
        readLocal: async () => {
          throw new SteamLocalLibraryError("steam-library-empty");
        },
        ...collectionLog,
      }),
      SteamPrivateProfileError
    );
  });

  it("reports which part of Steam's local state is missing", async () => {
    await assert.rejects(
      collectSteamSnapshotSource({
        sources: {
          linkedSteamId64,
          local: { kind: "signed-out", steamDir: "C:/Steam" },
          store: null,
        },
        signal: new AbortController().signal,
        readStore: async () => assert.fail("no store session"),
        readLocal: async () => {
          throw new SteamLocalLibraryError("steam-signed-out");
        },
        ...collectionLog,
      }),
      (error: unknown) =>
        error instanceof SteamLocalLibraryError &&
        error.failure === "steam-signed-out"
    );
  });

  it("propagates cancellation instead of falling back", async () => {
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      collectSteamSnapshotSource({
        sources: {
          linkedSteamId64,
          local: localSignedIn(),
          store: async () => {
            const error = new Error("steam-sync-aborted");
            error.name = "AbortError";
            throw error;
          },
        },
        signal: controller.signal,
        readStore: async () => assert.fail("cancelled before any request"),
        readLocal: async () => {
          throw new Error("unreachable");
        },
        ...collectionLog,
      }),
      { name: "AbortError" }
    );
  });
});

const localPayloadSource = (
  store: SteamSyncSources["store"]
): SteamSyncSources => ({
  linkedSteamId64,
  local: localSignedIn(),
  store,
});

const payload = {
  playTimeInSeconds: 3600,
  lastPlayedAt: "2026-12-01T00:00:00.000Z",
};

describe("collectSteamGamePayload", () => {
  it("reads one game from GNF's Store session", async () => {
    const received = await collectSteamGamePayload({
      sources: localPayloadSource(
        runnerFor(storeSession(async () => ownedGamesResponse([])))
      ),
      steamAppId: "620",
      signal: new AbortController().signal,
      readStore: async () => payload,
      readLocal: async () => {
        throw new Error("unreachable");
      },
      ...collectionLog,
    });

    assert.deepEqual(received, payload);
  });

  it("uses Steam's local records when the game is no longer reported", async () => {
    const received = await collectSteamGamePayload({
      sources: localPayloadSource(
        runnerFor(storeSession(async () => new Response()))
      ),
      steamAppId: "620",
      signal: new AbortController().signal,
      readStore: async () => {
        throw new Error("steam-game-not-found:620");
      },
      readLocal: async () => ({ playTimeInSeconds: 60, lastPlayedAt: null }),
      ...collectionLog,
    });

    assert.deepEqual(received, { playTimeInSeconds: 60, lastPlayedAt: null });
  });

  it("uses Steam's local records without any Store session", async () => {
    let local = 0;
    const received = await collectSteamGamePayload({
      sources: localPayloadSource(null),
      steamAppId: "620",
      signal: new AbortController().signal,
      readStore: async () => {
        throw new Error("unreachable");
      },
      readLocal: async () => {
        local += 1;
        return payload;
      },
      ...collectionLog,
    });

    assert.equal(local, 1);
    assert.deepEqual(received, payload);
  });

  it("uses Steam's local records when the single-game request is refused", async () => {
    // Only the library path maps 401 to a session error; a per-game request
    // reaches this module raw and must still be answered locally.
    const received = await collectSteamGamePayload({
      sources: localPayloadSource(
        runnerFor(storeSession(async () => new Response()))
      ),
      steamAppId: "620",
      signal: new AbortController().signal,
      readStore: async () => {
        throw new SteamWebApiHttpError(401);
      },
      readLocal: async () => ({ playTimeInSeconds: 60, lastPlayedAt: null }),
      ...collectionLog,
    });

    assert.deepEqual(received, { playTimeInSeconds: 60, lastPlayedAt: null });
  });

  it("fails when the single-game request breaks for another reason", async () => {
    let local = false;
    await assert.rejects(
      collectSteamGamePayload({
        sources: localPayloadSource(
          runnerFor(storeSession(async () => new Response()))
        ),
        steamAppId: "620",
        signal: new AbortController().signal,
        readStore: async () => {
          throw new SteamWebApiHttpError(500);
        },
        readLocal: async () => {
          local = true;
          return payload;
        },
        ...collectionLog,
      }),
      (error: unknown) =>
        error instanceof SteamWebApiHttpError && error.status === 500
    );
    assert.equal(local, false);
  });
});
