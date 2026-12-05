import { useCallback, useEffect, useState } from "react";
import { AlertIcon, CheckCircleFillIcon } from "@primer/octicons-react";
import { Boxes, Download, RefreshCw } from "lucide-react";

import { Button } from "@renderer/components";
import type {
  RecompLauncherAppProgress,
  RecompLauncherAppStatus,
} from "@types";
import { SettingsIntegrationCard } from "./settings-integration-card";
import "./recomplauncher-app-section.scss";

type Tone = "neutral" | "success" | "warning";

const statusLabel = (
  status: RecompLauncherAppStatus | null,
  progress: RecompLauncherAppProgress | null
) => {
  if (!status) return "Checking…";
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
  if (status.source === "external") return "Installed outside GNF";
  if (!status.installedVersion) return "Not installed";
  if (status.updateAvailable && status.latestVersion) {
    return `v${status.installedVersion} · update v${status.latestVersion} available`;
  }
  return `Installed v${status.installedVersion}`;
};

const statusTone = (
  status: RecompLauncherAppStatus | null,
  progress: RecompLauncherAppProgress | null
): Tone => {
  if (!status || progress) return "neutral";
  if (!status.supported) return "warning";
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

  const load = useCallback(async (refresh = false) => {
    try {
      const next = await window.electron.getRecompLauncherAppStatus(refresh);
      setStatus(next);
    } catch {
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

  const managed = status?.source === "managed";
  const external = status?.source === "external";
  const percent = progress
    ? Math.round(
        (progress.total && progress.total > 0
          ? progress.loaded / progress.total
          : progress.fraction || 0) * 100
      )
    : 0;

  return (
    <SettingsIntegrationCard
      title="RecompLauncher"
      logo={<Boxes size={20} />}
      status={statusLabel(status, progress)}
      statusTone={statusTone(status, progress)}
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
            {managed && (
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
          {external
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
                {status.source === "external"
                  ? "Outside GNF"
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
            ) : (
              <>
                <CheckCircleFillIcon size={12} /> Up to date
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
            <span
              className="recomplauncher-app__path"
              title={status.executablePath}
            >
              {status.executablePath}
            </span>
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
