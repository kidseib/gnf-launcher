import { useCallback, useEffect, useState } from "react";
import { AlertIcon, CheckCircleFillIcon } from "@primer/octicons-react";
import { Boxes, Download, ImageDown, RefreshCw } from "lucide-react";

import { Button } from "@renderer/components";
import type {
  RecompLauncherAppProgress,
  RecompLauncherAppStatus,
} from "@types";
import { getSourceWebsite } from "../../../../shared/source-websites.js";
import { SettingsIntegrationCard } from "./settings-integration-card";
import "./recomplauncher-app-section.scss";

type Tone = "neutral" | "success" | "warning";

const statusLabel = (
  status: RecompLauncherAppStatus | null,
  progress: RecompLauncherAppProgress | null,
  error: string | null
) => {
  if (!status) return error ? "State unavailable" : "Checking…";
  if (!status.supported) return "Not installable on this system";
  if (progress?.phase === "downloading") {
    const percent =
      progress.total && progress.total > 0
        ? Math.min(Math.round((progress.loaded / progress.total) * 100), 100)
        : null;
    return percent === null
      ? `Downloading v${progress.version}…`
      : `Downloading v${progress.version} · ${percent}%`;
  }
  if (progress?.phase === "extracting") return "Unpacking…";
  if (progress?.phase === "installing") return "Installing…";
  if (progress?.phase === "checking") return "Checking for releases…";
  if (status.managedRecordPresent && status.source !== "managed") {
    return "Managed install is damaged";
  }
  if (status.source === "external") {
    const version = status.externalVersion
      ? `v${status.externalVersion} outside GNF`
      : "Installed outside GNF";
    return status.updateAvailable && status.latestVersion
      ? `${version} · newer v${status.latestVersion} available`
      : version;
  }
  if (!status.installedVersion) return "Not installed";
  if (status.updateAvailable && status.latestVersion) {
    return `v${status.installedVersion} · update v${status.latestVersion} available`;
  }
  return `Installed v${status.installedVersion}`;
};

const statusTone = (
  status: RecompLauncherAppStatus | null,
  progress: RecompLauncherAppProgress | null,
  error: string | null
): Tone => {
  if (!status) return error ? "warning" : "neutral";
  if (progress) return "neutral";
  if (!status.supported) return "warning";
  if (status.managedRecordPresent && status.source !== "managed") {
    return "warning";
  }
  if (status.source === "external") return "neutral";
  if (!status.installedVersion) return "neutral";
  return status.updateAvailable ? "warning" : "success";
};

export function RecompLauncherAppSection() {
  const [status, setStatus] = useState<RecompLauncherAppStatus | null>(null);
  const [progress, setProgress] = useState<RecompLauncherAppProgress | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [artState, setArtState] = useState<{
    busy: boolean;
    message: string | null;
  }>({ busy: false, message: null });

  /**
   * Fills missing art and metadata on games already in the library. Import
   * and detection both do this, but a game imported while the catalogue was
   * down (or through an older build) keeps no cover until someone asks.
   */
  const updateArt = async () => {
    setArtState({ busy: true, message: null });
    try {
      const { scanned, updated, failed } =
        await window.electron.refreshRecompLauncherMetadata();
      setArtState({
        busy: false,
        message:
          failed > 0
            ? `Updated ${updated} of ${scanned} RecompLauncher ${scanned === 1 ? "game" : "games"}; ${failed} could not be saved. Try again.`
            : updated > 0
              ? `Updated art and metadata for ${updated} of ${scanned} RecompLauncher ${scanned === 1 ? "game" : "games"}.`
              : scanned === 0
                ? "No RecompLauncher games are in your library yet."
                : "Every RecompLauncher game already has its art and metadata.",
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setArtState({
        busy: false,
        message: message.replace(
          /^Error invoking remote method '[^']+': Error: /,
          ""
        ),
      });
    }
  };

  const load = useCallback(async (refresh = false) => {
    try {
      const next = await window.electron.getRecompLauncherAppStatus(refresh);
      setStatus(next);
    } catch {
      // Never leave the previous “Installed” badge on screen after a failed
      // read; the card switches to an explicit unavailable state instead.
      setStatus(null);
      setError("GNF could not read the RecompLauncher install state.");
    }
  }, []);

  useEffect(() => {
    void load();
    void window.electron.isRecompLauncherAppInstalling().then((running) => {
      if (running) {
        setBusy(true);
        setProgress({
          phase: "checking",
          loaded: 0,
          total: null,
          fraction: 0,
          version: null,
        });
      }
    });
    return window.electron.onRecompLauncherAppProgress((event) => {
      setProgress(event.phase === "done" ? null : event);
      if (event.phase === "error") {
        setBusy(false);
        setError(event.message ?? "RecompLauncher could not be installed.");
      }
      if (event.phase === "done") {
        setBusy(false);
        void load();
      }
    });
  }, [load]);

  const install = async () => {
    setBusy(true);
    setError(null);
    setConfirmingRemove(false);
    setProgress({
      phase: "checking",
      loaded: 0,
      total: null,
      fraction: 0,
      version: null,
    });
    try {
      const next = await window.electron.installRecompLauncherApp();
      setStatus(next);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(
        message.replace(/^Error invoking remote method '[^']+': Error: /, "")
      );
      // Keep showing the previous install, never a half-applied state.
      await load();
    } finally {
      setProgress(null);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirmingRemove) {
      setConfirmingRemove(true);
      return;
    }
    setBusy(true);
    setConfirmingRemove(false);
    setError(null);
    try {
      const next = await window.electron.removeRecompLauncherApp();
      setStatus(next);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(
        message.replace(/^Error invoking remote method '[^']+': Error: /, "")
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    setError(null);
    try {
      await window.electron.openRecompLauncherApp();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(
        message.replace(/^Error invoking remote method '[^']+': Error: /, "")
      );
    }
  };

  const managed = status?.source === "managed";
  const external = status?.source === "external";
  const damaged = Boolean(
    status?.managedRecordPresent && status.source !== "managed"
  );
  const percent = progress
    ? Math.round(
        (progress.total && progress.total > 0
          ? progress.loaded / progress.total
          : progress.fraction || 0) * 100
      )
    : 0;

  return (
    <SettingsIntegrationCard
      title={
        <a
          className="settings-integration-card__title-link"
          href={
            getSourceWebsite("RecompLauncher") ?? "https://recomplauncher.com"
          }
          onClick={(event) => {
            event.preventDefault();
            void window.electron
              .openExternal(
                getSourceWebsite("RecompLauncher") ??
                  "https://recomplauncher.com"
              )
              .catch(() => {});
          }}
        >
          RecompLauncher
        </a>
      }
      logo={<Boxes size={20} />}
      status={statusLabel(status, progress, error)}
      statusTone={statusTone(status, progress, error)}
      loading={!status && !error}
      actions={
        status?.supported ? (
          <>
            {!external && (
              <Button
                type="button"
                theme="outline"
                disabled={busy}
                onClick={() => void install()}
              >
                <Download size={16} />
                {managed
                  ? status.updateAvailable
                    ? "Update"
                    : "Reinstall"
                  : "Install"}
              </Button>
            )}
            {(managed || external) && status.executablePath && (
              <Button
                type="button"
                theme="outline"
                disabled={busy}
                onClick={() => void open()}
              >
                Open RecompLauncher
              </Button>
            )}
            {status.managedRecordPresent && (
              <Button
                type="button"
                theme="outline"
                disabled={busy}
                onClick={() => void remove()}
              >
                {confirmingRemove ? "Confirm remove" : "Remove"}
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      <div className="recomplauncher-app">
        <p className="recomplauncher-app__copy">
          {damaged
            ? "GNF owns a RecompLauncher folder here but its executable is missing or damaged. Remove it, then install again to repair the managed copy."
            : external
              ? "GNF found RecompLauncher already installed and uses that copy. It is not moved, upgraded or changed; remove it yourself if you want GNF to manage it."
              : "GNF installs RecompLauncher itself: it downloads the published build, checks its SHA-256, unpacks it into GNF's own folder and keeps it up to date. Nothing else to download by hand."}
        </p>

        {busy && progress && (
          <div className="recomplauncher-app__progress" role="status">
            <div
              className="recomplauncher-app__progress-bar"
              style={{ width: `${Math.max(percent, 4)}%` }}
            />
            <span>
              {progress.phase === "downloading"
                ? `${percent}%`
                : progress.phase === "checking"
                  ? "Contacting GitHub…"
                  : "Working…"}
            </span>
          </div>
        )}

        {error && (
          <p className="recomplauncher-app__error" role="alert">
            <AlertIcon size={14} /> {error}
            <button
              type="button"
              className="recomplauncher-app__link"
              onClick={() => void load(true)}
            >
              Retry
            </button>
          </p>
        )}

        {!error && status?.releaseError && (
          <p className="recomplauncher-app__warning" role="status">
            <AlertIcon size={14} /> {status.releaseError}
          </p>
        )}

        {status && !status.supported && status.unsupportedReason && (
          <p className="recomplauncher-app__warning" role="status">
            <AlertIcon size={14} /> {status.unsupportedReason}
          </p>
        )}

        {status?.supported && (
          <dl className="recomplauncher-app__facts">
            <div>
              <dt>Latest release</dt>
              <dd>
                {status.latestVersion ? `v${status.latestVersion}` : "Unknown"}
              </dd>
            </div>
            <div>
              <dt>Installed</dt>
              <dd>
                {status.managedRecordPresent && status.source !== "managed"
                  ? "Damaged"
                  : status.source === "external"
                    ? status.externalVersion
                      ? `v${status.externalVersion} (outside GNF)`
                      : "Outside GNF"
                    : status.installedVersion
                      ? `v${status.installedVersion}`
                      : "Not installed"}
              </dd>
            </div>
          </dl>
        )}

        {status?.source === "managed" && status.executablePath && (
          <p className="recomplauncher-app__meta">
            {status.updateAvailable ? (
              <>
                <AlertIcon size={12} /> Update available: v
                {status.installedVersion} → v{status.latestVersion}
              </>
            ) : status.latestVersion ? (
              <>
                <CheckCircleFillIcon size={12} /> Up to date
              </>
            ) : (
              <>
                <CheckCircleFillIcon size={12} /> Installed v
                {status.installedVersion} · latest not checked
              </>
            )}
            <span
              className="recomplauncher-app__path"
              title={status.installPath ?? ""}
            >
              {status.installPath}
            </span>
          </p>
        )}

        {status?.source === "external" && status.executablePath && (
          <p className="recomplauncher-app__meta">
            <CheckCircleFillIcon size={12} /> Using the existing installation
            {status.updateAvailable && status.latestVersion ? (
              <>
                · v{status.externalVersion ?? "?"} is older than v
                {status.latestVersion}; update it in RecompLauncher
              </>
            ) : null}
            <span
              className="recomplauncher-app__path"
              title={status.executablePath}
            >
              {status.executablePath}
            </span>
          </p>
        )}

        {artState.message && (
          <p className="recomplauncher-app__meta" role="status">
            {artState.message}
          </p>
        )}

        <div className="recomplauncher-app__actions">
          <Button
            type="button"
            theme="outline"
            disabled={busy}
            onClick={() => void load(true)}
          >
            <RefreshCw size={14} /> Check for releases
          </Button>
          <Button
            type="button"
            theme="outline"
            disabled={artState.busy}
            onClick={() => void updateArt()}
          >
            <ImageDown size={14} />
            {artState.busy ? "Updating art…" : "Update art & metadata"}
          </Button>
          <button
            type="button"
            className="recomplauncher-app__link"
            onClick={() =>
              void window.electron.openExternal(
                status?.projectUrl ??
                  "https://github.com/elripalda/RecompLauncher/releases"
              )
            }
          >
            Release notes
          </button>
        </div>
      </div>
    </SettingsIntegrationCard>
  );
}
