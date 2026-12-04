import { app } from "electron";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { Client, Instance, createRequest } from "@itchio/butlerd";
import {
  mapCavesPage,
  mapOwnedKeysPage,
  mapUpdateCaveIds,
} from "./butler-messages.js";
import type { ItchButlerApi } from "./itch-provider.js";
import type { ItchCaveInfo } from "./butler-messages.js";

const loginRequest = createRequest<
  { apiKey: string },
  { profile: { id: number } }
>("Profile.LoginWithAPIKey");

const ownedKeysRequest = createRequest<Record<string, unknown>, unknown>(
  "Fetch.ProfileOwnedKeys"
);

const cavesRequest = createRequest<Record<string, unknown>, unknown>(
  "Fetch.Caves"
);

const checkUpdateRequest = createRequest<Record<string, unknown>, unknown>(
  "CheckUpdate"
);

export const ITCH_BUTLER_TIMEOUT_MS = 120_000;
const CAVES_PAGE_SIZE = 100;

export interface ButlerSessionOptions {
  butlerExecutable: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * Runs `run` against a short-lived butler daemon.
 *
 * The daemon is spawned against a temporary database so it cannot disturb an
 * installed itch app's own butler.db, exactly like the fork's previous import.
 * Cleanup always cancels the daemon and removes the temporary directory.
 */
export const withButlerSession = async <T>(
  options: ButlerSessionOptions,
  run: (api: ItchButlerApi) => Promise<T>
): Promise<T> => {
  options.signal?.throwIfAborted();
  const temporary = await mkdtemp(
    path.join(app.getPath("temp"), "hydra-itch-")
  );
  const instance = new Instance({
    butlerExecutable: options.butlerExecutable,
    args: [
      "--dbpath",
      path.join(temporary, "butler.db"),
      "--destiny-pid",
      String(process.pid),
    ],
  });

  void instance.promise().catch(() => {});

  const abortSession = () => {
    void instance.cancel().catch(() => {});
  };

  options.signal?.addEventListener("abort", abortSession, { once: true });

  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    options.signal?.throwIfAborted();
    const work = (async () => {
      const client = new Client(await instance.getEndpoint());

      const api: ItchButlerApi = {
        async loginWithApiKey(apiKey) {
          const { profile } = await client.call(loginRequest, { apiKey });
          if (!Number.isSafeInteger(profile?.id) || profile.id <= 0) {
            throw new Error("itch-login-invalid-profile");
          }
          return { profileId: profile.id };
        },

        async fetchOwnedKeys(input) {
          const result = await client.call(ownedKeysRequest, {
            profileId: input.profileId,
            limit: input.limit,
            ...(input.cursor ? { cursor: input.cursor } : {}),
            fresh: input.fresh,
          });

          return mapOwnedKeysPage(result);
        },

        async fetchCaves() {
          const caves: ItchCaveInfo[] = [];
          const cursors = new Set<string>();
          let cursor: string | undefined;

          do {
            const page = mapCavesPage(
              await client.call(cavesRequest, {
                limit: CAVES_PAGE_SIZE,
                ...(cursor ? { cursor } : {}),
              })
            );

            caves.push(...page.items);
            cursor = page.nextCursor ?? undefined;

            if (cursor) {
              if (cursors.has(cursor)) throw new Error("itch-caves-page-loop");
              cursors.add(cursor);
            }
          } while (cursor);

          return caves;
        },

        async checkUpdates(caveIds) {
          if (caveIds.length === 0) return [];

          const result = await client.call(checkUpdateRequest, {
            caveIds: [...caveIds],
          });

          return mapUpdateCaveIds(result);
        },
      };

      return run(api);
    })();

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(
        () => reject(new Error("itch-butler-timeout")),
        options.timeoutMs ?? ITCH_BUTLER_TIMEOUT_MS
      );
    });

    return await Promise.race([work, timeoutPromise]);
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abortSession);
    await instance.cancel().catch(() => {});
    await rm(temporary, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
};
