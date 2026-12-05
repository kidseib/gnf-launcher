/**
 * Bundled itch.io provider.
 *
 * The account, the owned catalogue, the downloader and the install folder all
 * live in the main process behind the explicit `integration:itch` permission, so
 * plugin code never receives an API key, a signed URL or a filesystem handle.
 * This file only maps provider actions onto those host calls.
 */
(function () {
  "use strict";

  const PROVIDER_ID = "org.hydra.itch.provider";
  const NOT_CONNECTED =
    "Connect your itch.io account in Settings → Integrations, then refresh this provider.";

  const messageOf = (error) => {
    const raw = error && error.message ? String(error.message) : String(error);
    return raw.replace(/^Error:\s*/, "");
  };

  const toProviderGames = (snapshot) => {
    const games = Array.isArray(snapshot && snapshot.games)
      ? snapshot.games
      : [];
    return games.map((game) => ({
      objectId: String(game.objectId),
      title: game.title,
      coverImageUrl: game.coverImageUrl || null,
      iconUrl: game.iconUrl || null,
      installed: Boolean(game.installed && game.installFolder),
      executablePath: game.executablePath || null,
      installFolder: game.installFolder || null,
      providerVersion: game.providerVersion || null,
      updateAvailable: Boolean(game.updateAvailable),
    }));
  };

  async function readLibrary() {
    const account = await hydra.integrations.itch.connected();
    if (!account || account.connected !== true) {
      throw new Error(NOT_CONNECTED);
    }
    const snapshot = await hydra.integrations.itch.owned({});
    if (!snapshot || !Array.isArray(snapshot.games)) {
      throw new Error(
        "itch.io did not return a library for this account. Try again in a moment."
      );
    }
    return toProviderGames(snapshot);
  }

  async function runInstall(context) {
    const job = context && context.job;
    if (!job || !job.jobId || !job.destination) {
      return {
        kind: "message",
        message: "An itch.io install needs a running download job.",
      };
    }
    try {
      const result = await hydra.integrations.itch.install({
        objectId: context.objectId,
        title: context.title,
        destination: job.destination,
        jobId: job.jobId,
      });
      if (!result || typeof result.installFolder !== "string") {
        return {
          kind: "failed",
          message: "GNF installed the files but could not register the game.",
        };
      }
      return {
        kind: "installed",
        manifest: {
          installFolder: result.installFolder,
          executablePath: result.executablePath || null,
          version:
            typeof result.version === "string" ? result.version : undefined,
          installedSizeInBytes:
            typeof result.sizeBytes === "number" ? result.sizeBytes : null,
          files: [],
        },
      };
    } catch (error) {
      return { kind: "failed", message: messageOf(error) };
    }
  }

  hydra.registerProvider({
    id: PROVIDER_ID,

    async enumerate() {
      return readLibrary();
    },

    async launch(context) {
      if (
        typeof context.executablePath === "string" &&
        context.executablePath
      ) {
        return { kind: "launch", executablePath: context.executablePath };
      }
      return {
        kind: "message",
        message:
          "This itch.io game is not installed yet. Install it from the itch.io card in Settings → Integrations.",
      };
    },

    async install(context) {
      return runInstall(context);
    },

    async update(context) {
      return runInstall(context);
    },

    async uninstall(context) {
      const job = context && context.job;
      if (!job || !job.jobId) {
        return {
          kind: "message",
          message: "An itch.io uninstall needs a running job.",
        };
      }
      try {
        const result = await hydra.integrations.itch.uninstall({
          objectId: context.objectId,
          jobId: job.jobId,
        });
        if (!result || result.removed !== true) {
          return {
            kind: "failed",
            message: "GNF found no itch.io install to remove for this game.",
          };
        }
        return { kind: "uninstalled" };
      } catch (error) {
        return { kind: "failed", message: messageOf(error) };
      }
    },
  });
})();
