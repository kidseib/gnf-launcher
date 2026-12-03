import type { GameShop } from "../types/game.types.js";

/**
 * Local providers are owned by this installation, not by a Hydra account.
 * Their library preferences must work signed out and must never be sent to the
 * profile API (which does not know these games and would reject the request).
 */
export const isLocalOnlyLibraryShop = (shop: GameShop): boolean =>
  shop === "itch" || shop === "custom" || shop === "launchbox";

/**
 * "Hide from others" is a profile setting. Local-only games have no profile
 * record, so the same menu action must hide the game from this library instead
 * of doing nothing visible.
 */
export const getLocalVisibilityField = (
  shop: GameShop,
  field: "isHiddenFromOthers" | "isConcealed"
): "isHiddenFromOthers" | "isConcealed" =>
  field === "isHiddenFromOthers" && isLocalOnlyLibraryShop(shop)
    ? "isConcealed"
    : field;
