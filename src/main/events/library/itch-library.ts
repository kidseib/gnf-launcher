import { app, dialog, shell } from "electron";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { Client, Instance, createRequest } from "@itchio/butlerd";
import { db, gamesSublevel, levelKeys } from "@main/level";
import type { Game } from "@types";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

type OwnedKeysPage = {
  items: Array<{ game?: { id: number; title: string } }>;
  nextCursor?: string;
};

const login = createRequest<{ apiKey: string }, { profile: { id: number } }>(
  "Profile.LoginWithAPIKey"
);
const ownedKeys = createRequest<
  { profileId: number; limit: number; cursor?: string; fresh: boolean },
  OwnedKeysPage
>("Fetch.ProfileOwnedKeys");

let importing = false;

registerEvent("importItchLibrary", async (event, key: unknown) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  const apiKey =
    typeof key === "string" && key.length <= 1024 ? key.trim() : "";
  if (importing) throw new Error("An itch.io import is already running.");
  if (!apiKey) throw new Error("Enter an itch.io API key and try again.");

  importing = true;
  try {
    const selection = await dialog.showOpenDialog({
      title: "Select the official itch.io Butler executable",
      properties: ["openFile"],
    });
    if (selection.canceled) return null;
    const executable = selection.filePaths[0];
    if (!executable || !/^butler(?:\.exe)?$/i.test(path.basename(executable))) {
      throw new Error("Select butler or butler.exe from itch.io.");
    }

    const temporary = await mkdtemp(
      path.join(app.getPath("temp"), "hydra-itch-")
    );
    try {
      const instance = new Instance({
        butlerExecutable: executable,
        args: [
          "--dbpath",
          path.join(temporary, "butler.db"),
          "--destiny-pid",
          String(process.pid),
        ],
      });
      void instance.promise().catch(() => {});
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        const fetchGames = async () => {
          const client = new Client(await instance.getEndpoint());
          const { profile } = await client.call(login, { apiKey });
          const games = new Map<number, string>();
          const cursors = new Set<string>();
          let cursor: string | undefined;
          do {
            const result: OwnedKeysPage = await client.call(ownedKeys, {
              profileId: profile.id,
              limit: 100,
              cursor,
              fresh: true,
            });
            for (const { game } of result.items) {
              if (
                game &&
                Number.isSafeInteger(game.id) &&
                game.id > 0 &&
                game.title?.trim()
              ) {
                games.set(game.id, game.title.trim());
              }
            }
            cursor = result.nextCursor;
            if (cursor) {
              if (cursors.has(cursor)) throw new Error("Repeated itch.io page");
              cursors.add(cursor);
            }
          } while (cursor);
          return games;
        };

        const games = await Promise.race([
          fetchGames(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(
              () => reject(new Error("itch.io import timed out")),
              90_000
            );
          }),
        ]);
        const existing = new Set(await gamesSublevel.keys().all());
        const batch = db.batch();
        let added = 0;
        for (const [id, title] of games) {
          const objectId = `itch-${id}`;
          const gameKey = levelKeys.game("custom", objectId);
          if (existing.has(gameKey)) continue;
          const game: Game = {
            objectId,
            shop: "custom",
            title,
            iconUrl: null,
            logoImageUrl: null,
            libraryHeroImageUrl: null,
            remoteId: null,
            isDeleted: false,
            playTimeInMilliseconds: 0,
            lastTimePlayed: null,
            addedToLibraryAt: new Date(),
            favorite: false,
          };
          batch.put(gameKey, game, { sublevel: gamesSublevel });
          added++;
        }
        await batch.write();
        return { added, owned: games.size };
      } catch {
        throw new Error(
          "Could not import itch.io games. Check Butler, your API key, and your connection."
        );
      } finally {
        clearTimeout(timeout);
        await instance.cancel().catch(() => {});
      }
    } finally {
      await rm(temporary, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      });
    }
  } finally {
    importing = false;
  }
});

registerEvent("openItchGame", async (event, objectId: unknown) => {
  assertTrustedRendererSender(event, { errorMessage: "itch-ipc-untrusted" });
  if (typeof objectId !== "string" || !/^itch-[1-9]\d{0,15}$/.test(objectId)) {
    throw new Error("Invalid itch.io game.");
  }
  const game = await gamesSublevel.get(levelKeys.game("custom", objectId));
  if (!game || game.isDeleted)
    throw new Error("This itch.io game is not in your library.");
  await shell.openExternal(
    `itch://install?game_id=${objectId.slice(5)}&launch`
  );
});
