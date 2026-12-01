import type { Game, GameShop } from "@types";

/**
 * Local providers are owned by this installation, not by a Hydra account.
 * Their library preferences must work signed out and must never be sent to the
 * profile API (which does not know these games and would reject the request).
 */
export const isLocalOnlyLibraryShop = (shop: GameShop): boolean =>
  shop === "itch" || shop === "custom" || shop === "launchbox";

/** Official stores mirror visibility/favourites/pins through the account. */
export const shouldSyncLibraryPreferenceToAccount = (
  shop: GameShop,
  isLoggedIn: boolean
): boolean => isLoggedIn && !isLocalOnlyLibraryShop(shop);

export const belongsToLibraryCollection = (
  game: Pick<Game, "isDeleted" | "isConcealed">,
  collection: "visible" | "hidden" | "all"
) =>
  !game.isDeleted &&
  (collection === "all" ||
    Boolean(game.isConcealed) === (collection === "hidden"));

export const resetAccountScopedGameState = (game: Game): Game => {
  const keepLocalVisibility = isLocalOnlyLibraryShop(game.shop);

  return {
    ...game,
    remoteId: null,
    isHiddenFromOthers: keepLocalVisibility
      ? Boolean(game.isHiddenFromOthers)
      : false,
    isConcealed: keepLocalVisibility ? Boolean(game.isConcealed) : false,
  };
};
