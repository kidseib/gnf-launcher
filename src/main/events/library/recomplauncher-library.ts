import { dialog } from "electron";

import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import {
  importRecompLauncherLibrary,
  getRecompLauncherLibraryPath,
  getRecompLauncherLibraryStatus,
  setRecompLauncherLibraryPath,
} from "@main/services/recomplauncher";

registerEvent("getRecompLauncherLibraryStatus", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  return getRecompLauncherLibraryStatus({
    libraryPath: await getRecompLauncherLibraryPath(),
  });
});

registerEvent("selectRecompLauncherLibraryPath", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  const result = await dialog.showOpenDialog({
    title: "Choose the RecompLauncher data folder",
    buttonLabel: "Use this folder",
    properties: ["openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return getRecompLauncherLibraryStatus({
      libraryPath: await getRecompLauncherLibraryPath(),
    });
  }

  const selectedPath = result.filePaths[0]!;
  const status = await getRecompLauncherLibraryStatus({
    libraryPath: selectedPath,
  });
  if (!status.found) {
    throw new Error(
      "No RecompLauncher library.json was found in that folder. Choose the folder that contains library.json, or the RecompLauncher data folder."
    );
  }

  await setRecompLauncherLibraryPath(selectedPath);
  return status;
});

registerEvent("clearRecompLauncherLibraryPath", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  await setRecompLauncherLibraryPath(null);
  return getRecompLauncherLibraryStatus();
});

registerEvent("importRecompLauncherLibrary", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });

  try {
    return await importRecompLauncherLibrary({
      libraryPath: await getRecompLauncherLibraryPath(),
    });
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
