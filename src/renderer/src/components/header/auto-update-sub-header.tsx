import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { SyncIcon } from "@primer/octicons-react";
import "./auto-update-header.scss";
import type { AppUpdaterEvent } from "@types";

export function AutoUpdateSubHeader() {
  const [isReadyToInstall, setIsReadyToInstall] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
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
      approvedVersion: string | null;
      isDownloading: boolean;
      canInstall: boolean;
    }) => {
      if (!active) return;
      if (state.approvedVersion) setNewVersion(state.approvedVersion);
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
