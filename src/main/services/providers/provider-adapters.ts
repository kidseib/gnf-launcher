import type { Game } from "@types";
import type {
  ProviderAdapter,
  ProviderEnumerationContext,
  ProviderGame,
  ProviderProgress,
} from "./provider-contract.js";

/**
 * Adapts an existing library source to the provider contract without touching
 * its own code path. Used for the Hydra cloud library (the source Steam and
 * Epic imports ultimately flow through) and exposed to plugins in M2.
 */

export interface RemoteLibraryGame {
  shop: Game["shop"];
  objectId: string;
  title: string;
  iconUrl?: string | null;
  libraryHeroImageUrl?: string | null;
}

export interface CloudLibraryProviderOptions {
  listGames: (
    context: ProviderEnumerationContext
  ) => Promise<readonly RemoteLibraryGame[]>;
}

export const createCloudLibraryProvider = (
  options: CloudLibraryProviderOptions
): ProviderAdapter => ({
  id: "cloud",
  shop: "steam",
  async enumerate(context) {
    const report = (progress: ProviderProgress) =>
      context.onProgress?.(progress);

    report({
      providerId: "cloud",
      phase: "enumerating",
      processed: 0,
      total: null,
    });

    const games = await options.listGames(context);

    report({
      providerId: "cloud",
      phase: "finalizing",
      processed: games.length,
      total: games.length,
    });

    return games.map(
      (game): ProviderGame => ({
        shop: game.shop,
        objectId: game.objectId,
        title: game.title,
        iconUrl: game.iconUrl ?? null,
        coverImageUrl: game.libraryHeroImageUrl ?? null,
      })
    );
  },
});
