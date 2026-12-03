import type { Game, GameShop } from "@types";
import {
  getLocalVisibilityField,
  isLocalOnlyLibraryShop,
} from "../../../shared/library-visibility.js";

export { isLocalOnlyLibraryShop };

/**
 * Applies a menu action to a local record. For local-only providers the
 * profile-facing "hide" action means hiding the game in this library, because
 * these games have no profile entry to hide.
 */
export const resolveLocalVisibilityChange = (
  game: Pick<Game, "isHiddenFromOthers" | "isConcealed">,
  shop: GameShop,
  field: "isHiddenFromOthers" | "isConcealed",
  value: boolean
): { isHiddenFromOthers: boolean; isConcealed: boolean } => {
  const localField = getLocalVisibilityField(shop, field);
  const next = {
    isHiddenFromOthers: Boolean(game.isHiddenFromOthers),
    isConcealed: Boolean(game.isConcealed),
  };
  next[localField] = value;
  return next;
};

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
