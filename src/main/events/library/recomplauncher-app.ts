import { shell } from "electron";

import type { RecompLauncherAppProgress } from "@types";
import {
  getRecompLauncherAppStatus,
  getRecompLauncherExecutablePath,
  getRecompLauncherInstalledStatus,
  installLatestRecompLauncher,
  removeRecompLauncherApp,
} from "@main/services/recomplauncher";

import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

const PROGRESS_CHANNEL = "on-recomplauncher-app-progress";

let activeInstall: Promise<unknown> | null = null;

registerEvent("getRecompLauncherInstalledStatus", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  return getRecompLauncherInstalledStatus();
});

registerEvent(
  "getRecompLauncherAppStatus",
  async (event, refresh?: boolean) => {
    assertTrustedRendererSender(event, {
      errorMessage: "recomplauncher-ipc-untrusted",
    });
    return getRecompLauncherAppStatus({ refresh: refresh === true });
  }
);

/**
 * One install at a time: two concurrent downloads would race for the same
 * staging folder, and the second swap would replace a build the first one just
 * verified.
 */
registerEvent("installRecompLauncherApp", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  if (activeInstall) throw new Error("recomplauncher/install-in-progress");

  const sender = event.sender;
  const emit = (progress: RecompLauncherAppProgress) => {
    if (!sender.isDestroyed()) sender.send(PROGRESS_CHANNEL, progress);
  };

  activeInstall = installLatestRecompLauncher({ onProgress: emit }).finally(
    () => {
      activeInstall = null;
    }
  );

  return activeInstall;
});

/** Removal shares the install lock: never delete the folder mid-download. */
registerEvent("removeRecompLauncherApp", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  if (activeInstall) throw new Error("recomplauncher/install-in-progress");

  const operation = removeRecompLauncherApp();
  activeInstall = operation.finally(() => {
    activeInstall = null;
  });
  return activeInstall;
});

registerEvent("openRecompLauncherApp", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  if (activeInstall) throw new Error("recomplauncher/install-in-progress");

  const executablePath = await getRecompLauncherExecutablePath();
  if (!executablePath) {
    throw new Error("RecompLauncher is not installed or could not be found.");
  }

  const error = await shell.openPath(executablePath);
  if (error) {
    throw new Error(`RecompLauncher could not be opened: ${error}`);
  }
});

registerEvent("isRecompLauncherAppInstalling", async (event) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });
  return activeInstall !== null;
});
