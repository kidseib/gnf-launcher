import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  describeItchError,
  fetchItchAccount,
  fetchItchOwnedGames,
  resolveItchUpload,
  selectItchUpload,
  ItchError,
  type ItchFetchJson,
} from "./itch-api.js";
import {
  installStaged,
  mergeStagedLibrary,
  normalizeStagedRecords,
  uninstallStaged,
  type StagedInstallIo,
  type StagedInstallRecords,
} from "../staged-install/engine.js";

const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-itch-test-"));
test.after(async () => {
  await fsp.rm(tempDir, { recursive: true, force: true });
});

const ITCH_SENTENCES = {
  "checksum-missing": "no-checksum",
  "checksum-mismatch": "checksum-mismatch",
  "size-mismatch": "size-mismatch",
  "no-executable": "no-executable",
  "already-installed": "already-installed",
};

const json = (status: number, body: unknown) => ({
  status,
  body: JSON.stringify(body),
});

const fixture = (
  routes: Record<string, () => { status: number; body: string }>
) =>
  (async (url: string) => {
    const route = Object.keys(routes).find((key) => url.includes(key));
    if (!route) return { status: 404, body: "{}" };
    return routes[route]!();
  }) as ItchFetchJson;

const endpoints = { api: "https://fixture.itch.test" };

test("validates the key and reads the account name", async () => {
  const account = await fetchItchAccount({
    apiKey: "secret-key",
    endpoints,
    fetchJson: fixture({
      "/profile": () => json(200, { user: { id: 7, username: "test-player" } }),
    }),
  });
  assert.deepEqual(account, { username: "test-player", userId: "7" });
});

test("a rejected key gets one actionable sentence and no key echo", async () => {
  const calls: string[] = [];
  await assert.rejects(
    fetchItchAccount({
      apiKey: "secret-key",
      endpoints,
      fetchJson: (async (
        _url: string,
        init?: { headers?: Record<string, string> }
      ) => {
        calls.push(String(init?.headers?.authorization));
        return { status: 401, body: "{}" };
      }) as ItchFetchJson,
    }),
    (error: unknown) => {
      assert.ok(error instanceof ItchError);
      assert.equal(error.code, "itch/invalid-key");
      assert.match(error.message, /Settings → API keys/);
      assert.doesNotMatch(error.message, /secret-key/);
      return true;
    }
  );
  assert.deepEqual(calls, ["Bearer secret-key"]);
});

test("offline and rate-limited responses map to sentences", async () => {
  const offline = await fetchItchAccount({
    apiKey: "key",
    endpoints,
    fetchJson: (async () => {
      throw new Error("ECONNREFUSED");
    }) as ItchFetchJson,
  }).catch((error: unknown) => error);
  assert.match(describeItchError(offline), /could not be reached/);

  const limited = await fetchItchAccount({
    apiKey: "key",
    endpoints,
    fetchJson: fixture({ "/profile": () => ({ status: 429, body: "{}" }) }),
  }).catch((error: unknown) => error);
  assert.match(describeItchError(limited), /limiting requests/);
});

test("pages through owned keys and skips unusable entries", async () => {
  const pages: string[] = [];
  const games = await fetchItchOwnedGames({
    apiKey: "key",
    endpoints,
    fetchJson: (async (url: string) => {
      pages.push(url);
      if (url.includes("page=3")) {
        return json(200, { per_page: 2, owned_keys: [] });
      }
      if (url.includes("page=2")) {
        return json(200, {
          per_page: 2,
          owned_keys: [
            {
              game: {
                id: 2,
                title: "Second Game",
                cover_url: "https://img/2.png",
              },
            },
            { game: { id: 0, title: "" } },
          ],
        });
      }
      return json(200, {
        per_page: 2,
        owned_keys: [
          {
            game: {
              id: 1,
              title: "Fixture Game",
              cover_url: "http://insecure/1.png",
            },
          },
          { game: { id: "bad", title: "Nope" } },
        ],
      });
    }) as ItchFetchJson,
  });
  assert.equal(pages.length, 3, "pagination stops on a short page");
  assert.deepEqual(
    games.map((game) => game.objectId),
    ["1", "2"]
  );
  assert.equal(games[0]?.coverImageUrl, null, "http covers are dropped");
  assert.equal(games[1]?.coverImageUrl, "https://img/2.png");
});

test("selects the newest Windows upload and refuses other platforms", () => {
  const uploads = [
    {
      id: 1,
      filename: "game-linux.zip",
      size: 10,
      updated_at: "2026-05-01",
      traits: ["p_linux"],
    },
    {
      id: 2,
      filename: "game-old.zip",
      size: 20,
      updated_at: "2026-01-01",
      traits: ["p_windows"],
    },
    {
      id: 3,
      filename: "game-new.zip",
      size: 30,
      updated_at: "2026-04-01",
      traits: ["p_windows"],
    },
  ];
  assert.equal(selectItchUpload({ uploads, platform: "win32" }).uploadId, "3");

  assert.throws(
    () => selectItchUpload({ uploads, platform: "linux" }),
    (error: unknown) =>
      error instanceof ItchError && error.code === "itch/unsupported-platform"
  );

  assert.throws(
    () => selectItchUpload({ uploads: [], platform: "win32" }),
    (error: unknown) =>
      error instanceof ItchError && error.code === "itch/no-upload"
  );
});

test("resolves an upload to a signed download URL", async () => {
  const resolved = await resolveItchUpload({
    gameId: "1",
    title: "Fixture Game",
    apiKey: "key",
    endpoints,
    platform: "win32",
    fetchJson: fixture({
      "/games/1/uploads": () =>
        json(200, {
          uploads: [
            {
              id: 9,
              filename: "fixture.zip",
              size: 1024,
              updated_at: "2026-02-02",
              traits: ["p_windows"],
            },
          ],
        }),
      "/uploads/9/download": () =>
        json(200, { url: "https://cdn.itch.test/fixture.zip?sig=abc" }),
    }),
  });
  assert.equal(
    resolved.downloadUrl,
    "https://cdn.itch.test/fixture.zip?sig=abc"
  );
  assert.equal(resolved.version, "2026-02-02");
});

/** Real filesystem IO with a hash and a size, like the app's itch IO. */
const createIo = (): StagedInstallIo => ({
  download: async (_url, destination) => {
    await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.writeFile(destination, BUILD_ONE);
  },
  sha256: async (filePath) =>
    createHash("sha256")
      .update(await fsp.readFile(filePath))
      .digest("hex"),
  size: async (filePath) => (await fsp.stat(filePath)).size,
  extract: async (_archive, outputDir) => {
    await fsp.mkdir(outputDir, { recursive: true });
    await fsp.writeFile(path.join(outputDir, "game.exe"), "MZ fixture");
  },
  remove: async (target) => {
    await fsp.rm(target, { recursive: true, force: true });
  },
  rename: async (from, to) => {
    await fsp.rename(from, to);
  },
  exists: async (target) =>
    fsp
      .access(target)
      .then(() => true)
      .catch(() => false),
  findExecutable: async (directory) => path.join(directory, "game.exe"),
});

const BUILD_ONE = Buffer.from("first build");

const planFor = (
  overrides: Partial<Parameters<typeof installStaged>[0]["plan"]> = {}
) => ({
  objectId: "1",
  title: "Fixture Game",
  fileName: "fixture.zip",
  sizeBytes: BUILD_ONE.length,
  version: "2026-02-02",
  sha256: null,
  downloadUrl: "https://cdn.itch.test/fixture.zip",
  ...overrides,
});

test("installs, reports the build, updates the version and uninstalls", async () => {
  const io = createIo();
  const records: StagedInstallRecords = {};
  const destination = path.join(tempDir, "Fixture Game");

  const installed = await installStaged({
    plan: planFor(),
    destination,
    workDir: path.join(tempDir, "downloads"),
    records,
    io,
    sentences: ITCH_SENTENCES,
    requireChecksum: false,
  });
  assert.equal(installed.version, "2026-02-02");
  assert.equal(
    await fsp.readFile(path.join(destination, "game.exe"), "utf8"),
    "MZ fixture"
  );

  const updated = await installStaged({
    plan: planFor({ version: "2026-06-06" }),
    destination,
    workDir: path.join(tempDir, "downloads"),
    records,
    io,
    sentences: ITCH_SENTENCES,
    requireChecksum: false,
    replace: true,
  });
  assert.equal(updated.version, "2026-06-06");

  const entries = mergeStagedLibrary({
    owned: [{ objectId: "1", title: "Fixture Game" }],
    records,
    latestVersions: { "1": "2026-06-06" },
  });
  assert.equal(entries[0]?.state, "installed");

  const removed = await uninstallStaged({ objectId: "1", records, io });
  assert.equal(removed, true);
  assert.equal(existsSync(destination), false);
  assert.deepEqual(records, {});
});

test("a tampered download leaves the previous build byte-identical", async () => {
  const io = createIo();
  const records: StagedInstallRecords = {};
  const destination = path.join(tempDir, "Tampered Game");
  await installStaged({
    plan: planFor({ objectId: "2", title: "Tampered Game" }),
    destination,
    workDir: path.join(tempDir, "downloads"),
    records,
    io,
    sentences: ITCH_SENTENCES,
    requireChecksum: false,
  });
  const before = await fsp.readFile(path.join(destination, "game.exe"));
  const recordBefore = { ...records["2"]! };

  await assert.rejects(
    installStaged({
      plan: planFor({
        objectId: "2",
        title: "Tampered Game",
        // itch publishes the size; a different body must not be installed.
        sizeBytes: BUILD_ONE.length + 99,
        version: "2026-09-09",
      }),
      destination,
      workDir: path.join(tempDir, "downloads"),
      records,
      io,
      sentences: ITCH_SENTENCES,
      requireChecksum: false,
      replace: true,
    }),
    /size-mismatch/
  );

  assert.deepEqual(
    await fsp.readFile(path.join(destination, "game.exe")),
    before
  );
  assert.deepEqual(records["2"], recordBefore);
});

test("uninstall removes only its own folder", async () => {
  const io = createIo();
  const records = normalizeStagedRecords(
    {
      "3": {
        title: "Kept Game",
        version: null,
        installFolder: path.join(tempDir, "Kept Game"),
        executablePath: null,
        sizeBytes: 1,
        installedAt: new Date().toISOString(),
      },
    },
    (key) => /^[1-9]\d{0,19}$/.test(key)
  );
  const other = path.join(tempDir, "other-provider-game");
  await fsp.mkdir(records["3"]!.installFolder, { recursive: true });
  await fsp.mkdir(other, { recursive: true });

  await uninstallStaged({ objectId: "3", records, io });
  assert.equal(existsSync(records["3"]?.installFolder ?? ""), false);
  assert.equal(existsSync(other), true);
});

test("stored records are re-validated", () => {
  const records = normalizeStagedRecords(
    {
      "1": {
        title: "Ok",
        version: "2026-02-02",
        installFolder: "C:/games/ok",
        executablePath: "C:/games/ok/game.exe",
        sizeBytes: 5,
        installedAt: "2026-02-02T00:00:00.000Z",
      },
      bad: { title: "Bad" },
      "2": { title: 1 },
    },
    (key) => /^[1-9]\d{0,19}$/.test(key)
  );
  assert.deepEqual(Object.keys(records), ["1"]);
});
