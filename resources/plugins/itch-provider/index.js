/**
 * Bundled itch.io provider.
 *
 * The plugin owns the provider mapping and the user-facing action decisions.
 * Butler access stays in the main process behind the explicit
 * `integration:itch` permission; no native module, process or filesystem API is
 * exposed to this context.
 */
(function () {
  "use strict";

  const API_KEY_NAME = "itch-api-key";
  const INSTALL_PROTOCOL = "itch:";

  const installUrl = (objectId) =>
    `${INSTALL_PROTOCOL}//install?game_id=${encodeURIComponent(objectId)}&launch`;

  const readApiKey = async () => {
    const apiKey = await hydra.credentials.get(API_KEY_NAME);
    if (typeof apiKey !== "string" || apiKey.trim().length === 0) {
      throw new Error("itch/not-authenticated");
    }
    return apiKey.trim();
  };

  const toProviderGames = (snapshot) => {
    const caveByGameId = new Map();
    for (const cave of Array.isArray(snapshot.caves) ? snapshot.caves : []) {
      if (!caveByGameId.has(cave.gameId)) caveByGameId.set(cave.gameId, cave);
    }
    const updated = new Set(
      Array.isArray(snapshot.updatedCaveIds) ? snapshot.updatedCaveIds : []
    );
    const executables =
      snapshot.executables && typeof snapshot.executables === "object"
        ? snapshot.executables
        : {};

    return (Array.isArray(snapshot.games) ? snapshot.games : []).map((game) => {
      const cave = caveByGameId.get(game.id);
      return {
        objectId: String(game.id),
        title: game.title,
        coverImageUrl: game.coverUrl || null,
        executablePath: cave ? executables[String(game.id)] || null : null,
        installFolder: cave ? cave.installFolder : null,
        installedSizeInBytes: cave ? cave.installedSizeInBytes : null,
        installRecordId: cave ? cave.caveId : null,
        installed: Boolean(cave),
        updateAvailable: cave ? updated.has(cave.caveId) : false,
      };
    });
  };

  hydra.registerProvider({
    id: "org.hydra.itch.provider",

    async enumerate() {
      const snapshot = await hydra.integrations.itch.library({
        apiKey: await readApiKey(),
      });

      for (const warning of snapshot.warnings || []) {
        hydra.warn(warning);
      }

      return toProviderGames(snapshot);
    },

    async launch(context) {
      if (context.executablePath && context.installFolder) {
        return { kind: "launch", executablePath: context.executablePath };
      }

      // A game owned but not installed is delegated to the official app, which
      // still owns the download and install location.
      return { kind: "external", url: installUrl(context.objectId) };
    },

    async install(context) {
      return { kind: "external", url: installUrl(context.objectId) };
    },

    async uninstall() {
      // Butler's uninstall needs the itch app's live cave database. Opening the
      // library is the only safe action from a short-lived provider session;
      // never delete an arbitrary folder from a plugin.
      return { kind: "external", url: "itch://library" };
    },
  });
})();
