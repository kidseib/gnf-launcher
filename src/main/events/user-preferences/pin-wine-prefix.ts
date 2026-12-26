import path from "node:path";

import type { Game } from "../../../types/level.types";
import { epicLinuxPrefixKey } from "../../services/epic/linux-runtime-protocol.js";

type PinnableGame = Pick<
  Game,
  "shop" | "objectId" | "executablePath" | "winePrefixPath" | "epicInstallation"
>;

/**
 * The Wine prefix a game without its own one uses under `defaultPrefixPath`.
 * Returns null when the game does not need a pin.
 */
export const getPinnedWinePrefixPath = (
  game: PinnableGame,
  defaultPrefixPath: string | null
): string | null => {
  if (game.winePrefixPath || !game.executablePath) return null;
  if (path.extname(game.executablePath).toLowerCase() !== ".exe") return null;
  if (!defaultPrefixPath) return null;

  const installation = game.epicInstallation;
  if (game.shop === "epic" && installation?.platform === "Windows") {
    return path.join(
      defaultPrefixPath,
      "epic",
      epicLinuxPrefixKey(installation.owner, installation.artifactId)
    );
  }

  return path.join(defaultPrefixPath, game.objectId);
};
