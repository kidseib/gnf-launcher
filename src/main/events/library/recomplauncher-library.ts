import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import {
  importRecompLauncherLibrary,
  getRecompLauncherLibraryStatus,
} from "@main/services/recomplauncher";

registerEvent("getRecompLauncherLibraryStatus", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  return getRecompLauncherLibraryStatus();
});

registerEvent("importRecompLauncherLibrary", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });

  try {
    return await importRecompLauncherLibrary();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "recomplauncher/library-not-found") {
      throw new Error(
        "RecompLauncher's library was not found. Open RecompLauncher once, install or add a game, then try again."
      );
    }
    if (message === "recomplauncher/no-launchable-games") {
      throw new Error(
        "No installed RecompLauncher game has a working executable. Launch one from RecompLauncher once, then retry."
      );
    }
    if (message === "recomplauncher/library-empty") {
      throw new Error("RecompLauncher has no installed games to import yet.");
    }
    throw error;
  }
});
