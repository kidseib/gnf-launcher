import updater, { UpdateInfo } from "electron-updater";
import { logger, WindowManager } from "@main/services";
import { AppUpdaterEvent, UserPreferences } from "@types";
import { app } from "electron";
import { publishNotificationUpdateReadyToInstall } from "@main/services/notifications";
import { db, levelKeys } from "@main/level";
import { isPortableBuild } from "@main/constants";
import {
  decideUpdate,
  getUpdateChannel,
  shouldAllowDowngrade,
  shouldAllowPrerelease,
} from "@main/update-policy";

import {
  selectPortableUpdateNotice,
  selectWindowsTesterUpdate,
  type PortableUpdateNotice,
} from "../portable-update";

import { getUpdateFeed } from "../branding";

const { autoUpdater } = updater;

const readOfficialReleases = async (): Promise<unknown> => {
  const response = await fetch(
    "https://api.github.com/repos/kidseib/gnf-launcher/releases?per_page=30",
    {
      headers: { Accept: "application/vnd.github+json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    }
  );
  return response.ok ? response.json() : null;
};
const sendEventsForDebug = false;

/** The candidate electron-updater currently holds, after policy approval. */
const getCurrentCandidateVersion = (): string | null =>
  (
    autoUpdater as unknown as {
      updateInfoAndProvider?: { info?: { version?: string } };
    }
  ).updateInfoAndProvider?.info?.version ?? null;

export class UpdateManager {
  private static portableUpdate: PortableUpdateNotice | null = null;
  private static updateCheck: Promise<boolean> | null = null;
  private static hasNotified = false;
  private static newVersion = "";
  private static approvedVersion: string | null = null;
  private static downloadedVersion: string | null = null;
  private static isDownloading = false;
  private static lastDecisionReason: string | null = null;

  /** Exposed for diagnostics pages and support bundles. */
  public static getLastDecisionReason() {
    return this.lastDecisionReason;
  }

  /**
   * Downloads the candidate only after `decideUpdate` approved it. This keeps
   * electron-updater from fetching a foreign or downgrade candidate merely
   * because it was seen in the release feed.
   */
  public static async downloadAvailableUpdate(): Promise<boolean> {
    if (!this.approvedVersion) {
      throw new Error("update/no-approved-version");
    }
    if (this.downloadedVersion === this.approvedVersion) return true;
    // Auto-install and a manual click can both reach this method; only one
    // download may be in flight at a time.
    if (this.isDownloading) return false;
    const candidate = getCurrentCandidateVersion();
    if (candidate !== this.approvedVersion) {
      // A newer check replaced the candidate after approval; never download a
      // version the user did not see or approve.
      this.approvedVersion = null;
      throw new Error("update/candidate-changed");
    }
    this.isDownloading = true;
    try {
      await autoUpdater.downloadUpdate();
      return true;
    } finally {
      this.isDownloading = false;
    }
  }

  /** Lets a remounted header restore the install/download buttons. */
  public static getUpdateState() {
    return {
      approvedVersion: this.approvedVersion,
      portableUpdate: this.portableUpdate,
      downloadedVersion: this.downloadedVersion,
      isDownloading: this.isDownloading,
      canInstall: this.canInstallDownloadedUpdate(),
    };
  }

  /** The restart action must never install an unapproved cached download. */
  public static canInstallDownloadedUpdate(): boolean {
    return (
      this.downloadedVersion !== null &&
      this.downloadedVersion === this.approvedVersion
    );
  }

  private static mockValuesForDebug() {
    this.sendEvent({ type: "update-available", info: { version: "3.3.1" } });
    this.sendEvent({ type: "update-downloaded" });
  }

  private static sendEvent(event: AppUpdaterEvent) {
    WindowManager.mainWindow?.webContents.send("autoUpdaterEvent", event);
  }

  private static async isAutoInstallEnabled() {
    if (process.platform === "darwin") return false;
    if (process.platform === "win32") {
      return process.env.PORTABLE_EXECUTABLE_FILE == null;
    }

    if (process.platform === "linux") {
      const userPreferences = await db.get<string, UserPreferences | null>(
        levelKeys.userPreferences,
        {
          valueEncoding: "json",
        }
      );

      return userPreferences?.enableAutoInstall === true;
    }

    return false;
  }

  public static checkForUpdates(): Promise<boolean> {
    this.updateCheck ??= this.performUpdateCheck().finally(() => {
      this.updateCheck = null;
    });
    return this.updateCheck;
  }

  private static async performUpdateCheck() {
    if (isPortableBuild) {
      // Portable binaries cannot safely replace themselves while running.
      if (app.isPackaged && process.platform === "win32") {
        try {
          this.portableUpdate = selectPortableUpdateNotice(
            app.getVersion(),
            await readOfficialReleases()
          );
          if (this.portableUpdate) {
            this.sendEvent({
              type: "update-available",
              info: {
                version: this.portableUpdate.version,
                portableReleaseUrl: this.portableUpdate.releaseUrl,
              },
            });
          }
        } catch (error) {
          logger.warn("Portable update check failed", error);
        }
      }
      return false;
    }

    const isAutoInstallAvailable = await this.isAutoInstallEnabled();
    const currentVersion = app.getVersion();
    if (this.isDownloading) return isAutoInstallAvailable;

    // Numeric GitHub prereleases are not discoverable via the normal stable
    // GitHub provider, even though they ship latest.yml. Only a build whose own
    // published release is marked as a test can opt into an exact test feed.
    let testerUpdate: ReturnType<typeof selectWindowsTesterUpdate> = null;
    if (app.isPackaged && process.platform === "win32") {
      try {
        testerUpdate = selectWindowsTesterUpdate(
          currentVersion,
          await readOfficialReleases()
        );
      } catch (error) {
        logger.warn("Tester release lookup failed; using standard feed", error);
      }
    }
    autoUpdater.setFeedURL(
      testerUpdate
        ? { provider: "generic", url: testerUpdate.feedUrl, channel: "latest" }
        : getUpdateFeed()
    );

    // The first GNF beta is an intentional epoch jump from the legacy
    // `4.4.2-mi.N` line. electron-updater would hide it as a downgrade, so
    // allow it to surface once; `decideUpdate` remains the gate and refuses
    // anything that is not a newer product version. Milestone: GNF 1.0.0-beta.1.
    autoUpdater.allowDowngrade = shouldAllowDowngrade(currentVersion);
    autoUpdater.allowPrerelease = shouldAllowPrerelease(currentVersion);
    // `getLatestVersion` reads `updater.channel`, not the feed options, when it
    // chooses which channel file and release tag to load.
    autoUpdater.channel = getUpdateChannel(currentVersion);

    autoUpdater
      .removeAllListeners()
      .on("update-available", (info: UpdateInfo) => {
        if (testerUpdate && info.version !== testerUpdate.version) {
          this.approvedVersion = null;
          logger.warn(
            "Ignoring tester update: manifest version does not match release tag"
          );
          return;
        }
        const decision = decideUpdate({
          currentVersion,
          candidateVersion: info.version,
          isPortable: isPortableBuild,
          platform: process.platform,
          autoInstallAllowed: isAutoInstallAvailable,
        });

        this.lastDecisionReason = decision.reason;

        if (decision.action === "ignore") {
          this.approvedVersion = null;
          logger.warn(
            `Ignoring update ${info.version} (${decision.reason}); this build is not replaced by that release`
          );
          return;
        }

        // From this point every download and install must refer to this exact
        // version. `autoDownload` is always off, so a candidate is fetched only
        // here (auto-install) or through the explicit user action below.
        this.approvedVersion = info.version;
        this.newVersion = info.version;
        this.sendEvent({ type: "update-available", info });

        if (
          decision.action === "auto-install" &&
          !this.isDownloading &&
          this.downloadedVersion !== info.version
        ) {
          if (getCurrentCandidateVersion() !== this.approvedVersion) {
            this.approvedVersion = null;
            logger.warn(
              "Not downloading: the candidate changed after approval"
            );
            return;
          }
          this.isDownloading = true;
          autoUpdater
            .downloadUpdate()
            .catch((error) => {
              logger.error("Failed to download approved update", error);
            })
            .finally(() => {
              this.isDownloading = false;
            });
        }
      })
      .on("update-downloaded", (info: UpdateInfo) => {
        if (info.version !== this.approvedVersion) {
          logger.warn(
            `Ignoring downloaded update ${info.version}: it was not approved (approved: ${this.approvedVersion ?? "none"})`
          );
          return;
        }
        this.isDownloading = false;
        this.downloadedVersion = info.version;
        this.sendEvent({ type: "update-downloaded" });

        if (!this.hasNotified) {
          this.hasNotified = true;
          publishNotificationUpdateReadyToInstall(this.newVersion);
        }
      })
      .on("update-not-available", () => {
        this.approvedVersion = null;
      })
      .on("error", (error: Error) => {
        this.approvedVersion = null;
        logger.error("Update check failed", error);
      });

    if (app.isPackaged) {
      // Never let electron-updater download or stage an unreviewed candidate,
      // and never install one just because the app quits.
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = isAutoInstallAvailable;
      try {
        const result = await autoUpdater.checkForUpdates();
        logger.log(`Check for updates result: ${result}`);
      } catch (error) {
        logger.warn("Update check failed", error);
      }
    } else if (sendEventsForDebug) {
      this.mockValuesForDebug();
    }

    return isAutoInstallAvailable;
  }
}
