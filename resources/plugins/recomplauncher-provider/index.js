"use strict";

hydra.registerProvider({
  id: "gg.gamesnotfound.recomplauncher.library",
  async enumerate() {
    const { games, skipped } =
      await hydra.integrations.recomplauncher.library();
    return {
      games: games.map(
        ({ objectId, title, executablePath, installFolder }) => ({
          objectId,
          title,
          executablePath,
          installFolder,
          installed: true,
        })
      ),
      skipped,
    };
  },
});
