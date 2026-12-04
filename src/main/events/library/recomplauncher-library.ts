import { dialog } from "electron";
import { pluginService } from "@main/services/plugins/plugin-service";
import {
  RECOMP_PLUGIN_ID,
  RECOMP_PROVIDER_ID,
} from "../../../shared/plugins/recomplauncher.js";

import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import {
  importRecompLauncherLibrary,
  getRecompLauncherLibraryPath,
  getRecompLauncherLibraryStatus,
  setRecompLauncherLibraryPath,
} from "@main/services/recomplauncher";

const getRecompMode = async () => {
  const mode = await pluginService.getManagedIntegration(
    RECOMP_PLUGIN_ID,
    RECOMP_PROVIDER_ID
  );
  if (mode === "unavailable") {
    throw new Error("Enable the RecompLauncher plugin in Settings → Plugins.");
  }
  return mode;
};

registerEvent("getRecompLauncherLibraryStatus", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  await getRecompMode();
  return getRecompLauncherLibraryStatus({
    libraryPath: await getRecompLauncherLibraryPath(),
  });
});

registerEvent("selectRecompLauncherLibraryPath", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  await getRecompMode();
  const result = await dialog.showOpenDialog({
    title: "Choose the RecompLauncher data folder",
    buttonLabel: "Use this folder",
    properties: ["openDirectory"],
  });
  await getRecompMode();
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

  await getRecompMode();
  await setRecompLauncherLibraryPath(selectedPath);
  return status;
});

registerEvent("clearRecompLauncherLibraryPath", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  await getRecompMode();
  await setRecompLauncherLibraryPath(null);
  return getRecompLauncherLibraryStatus();
});

registerEvent("importRecompLauncherLibrary", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });

  try {
    if ((await getRecompMode()) === "plugin") {
      const result = await pluginService.importProvider(
        RECOMP_PLUGIN_ID,
        RECOMP_PROVIDER_ID
      );
      return { ...result, path: null };
    }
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
