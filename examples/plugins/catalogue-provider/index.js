/*
 * A minimal provider. Install the signed package from GNF Extensions
 * (Settings -> Plugins), or point "Load folder" at this directory while
 * "Allow unsigned plugins" is on during development. The catalogue is seeded
 * on first run and can be replaced through the plugin's own storage.
 */
hydra.registerProvider({
  id: "gg.gamesnotfound.example-catalogue.provider",
  async enumerate() {
    const settings = await hydra.settings.get();
    const includeDemo = settings.includeDemo !== false;
    const stored = await hydra.storage.get("catalogue");

    if (!Array.isArray(stored)) {
      const seed = [
        {
          objectId: "example-catalogue-demo",
          title: "Example Catalogue Demo",
          coverImageUrl: null,
        },
      ];
      await hydra.storage.set("catalogue", seed);
      hydra.log("seeded the example catalogue");
      return includeDemo ? seed : [];
    }

    return stored
      .filter((game) => game && game.objectId && game.title)
      .filter(
        (game) => includeDemo || game.objectId !== "example-catalogue-demo"
      )
      .map((game) => ({
        objectId: String(game.objectId),
        title: String(game.title),
        coverImageUrl:
          typeof game.coverImageUrl === "string" ? game.coverImageUrl : null,
      }));
  },
});
