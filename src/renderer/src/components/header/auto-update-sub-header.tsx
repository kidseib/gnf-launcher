import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { SyncIcon } from "@primer/octicons-react";
import "./auto-update-header.scss";
import type { AppUpdaterEvent } from "@types";

export function AutoUpdateSubHeader() {
  const [isReadyToInstall, setIsReadyToInstall] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [portableReleaseUrl, setPortableReleaseUrl] = useState<string | null>(
    null
  );
  const [newVersion, setNewVersion] = useState<string | null>(null);

  const { t } = useTranslation("header");

  const handleClickInstallUpdate = () => {
    window.electron.restartAndInstallUpdate();
  };

  const handleClickDownloadUpdate = () => {
    setIsDownloading(true);
    window.electron
      .downloadUpdate()
      .catch(() => undefined)
      .finally(() => setIsDownloading(false));
  };

  useEffect(() => {
    let active = true;

    const restoreState = (state: {
      portableUpdate?: { version: string; releaseUrl: string } | null;
      approvedVersion: string | null;
      isDownloading: boolean;
      canInstall: boolean;
    }) => {
      if (!active) return;
      if (state.portableUpdate) {
        setPortableReleaseUrl(state.portableUpdate.releaseUrl);
        setNewVersion(state.portableUpdate.version);
      } else if (state.approvedVersion) setNewVersion(state.approvedVersion);
      setIsDownloading(state.isDownloading);
      if (state.canInstall) setIsReadyToInstall(true);
    };

    window.electron
      .getUpdateState()
      .then(restoreState)
      .catch(() => undefined);

    const unsubscribe = window.electron.onAutoUpdaterEvent(
      (event: AppUpdaterEvent) => {
        if (event.type == "update-available") {
          setNewVersion(event.info.version);
          setPortableReleaseUrl(event.info.portableReleaseUrl ?? null);
        }

        if (event.type == "update-downloaded") {
          setIsReadyToInstall(true);
          setIsDownloading(false);
          window.electron
            .getUpdateState()
            .then(restoreState)
            .catch(() => undefined);
        }
      }
    );

    window.electron.checkForUpdates().catch(() => undefined);

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (!newVersion) return null;

  if (portableReleaseUrl) {
    return (
      <header className="auto-update-sub-header">
        <button
          type="button"
          className="auto-update-sub-header__new-version-button"
          onClick={() =>
            void window.electron
              .openExternal(portableReleaseUrl)
              .catch(() => undefined)
          }
        >
          <SyncIcon
            className="auto-update-sub-header__new-version-icon"
            size={12}
          />
          {t("portable_update_available", {
            defaultValue:
              "Version {{version}} available — view portable update",
            version: newVersion,
          })}
        </button>
      </header>
    );
  }

  if (isReadyToInstall) {
    return (
      <header className="auto-update-sub-header">
        <button
          type="button"
          className="auto-update-sub-header__new-version-button"
          onClick={handleClickInstallUpdate}
        >
          <SyncIcon
            className="auto-update-sub-header__new-version-icon"
            size={12}
          />
          {t("version_available_install", { version: newVersion })}
        </button>
      </header>
    );
  }

  return (
    <header className="auto-update-sub-header">
      <button
        type="button"
        className="auto-update-sub-header__new-version-button"
        onClick={handleClickDownloadUpdate}
        disabled={isDownloading}
      >
        <SyncIcon
          className="auto-update-sub-header__new-version-icon"
          size={12}
        />
        {t("version_available_download", { version: newVersion })}
      </button>
    </header>
  );
}
