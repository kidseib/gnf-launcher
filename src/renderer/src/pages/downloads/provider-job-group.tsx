import {
  ClockIcon,
  DownloadIcon,
  PauseIcon,
  PlayIcon,
  SyncIcon,
  XCircleIcon,
} from "@primer/octicons-react";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { PluginProviderJobSummary } from "@types";

import { Button } from "@renderer/components";
import "./provider-job-group.scss";

const ACTIVE = new Set(["queued", "running", "paused", "cancelling"]);
const formatBytes = (bytes: number | null): string => {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024))
  );
  const value = bytes / 1024 ** exponent;
  return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
};

const formatEta = (seconds: number | null): string => {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))}s`;
  if (seconds < 3_600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.floor(seconds / 3_600)}h ${Math.ceil((seconds % 3_600) / 60)}m`;
};

const jobLabel = (
  job: PluginProviderJobSummary,
  t: (key: string) => string
) => {
  const action =
    job.action === "install"
      ? t("provider_job_installing")
      : job.action === "update"
        ? t("provider_job_updating")
        : t("provider_job_removing");

  switch (job.status) {
    case "queued":
      return t("provider_job_queued");
    case "paused":
      return `${action} · ${t("provider_job_paused")}`;
    case "cancelling":
      return t("provider_job_cancelling");
    case "cancelled":
      return t("provider_job_cancelled");
    case "completed":
      return t("provider_job_completed");
    case "failed":
      return t("provider_job_failed");
    case "interrupted":
      return t("provider_job_interrupted");
    default:
      return action;
  }
};

export function ProviderJobGroup({
  jobs,
  onDismiss,
}: Readonly<{
  jobs: PluginProviderJobSummary[];
  onDismiss: (jobId: string) => void;
}>) {
  const { t } = useTranslation("downloads");
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const visible = useMemo(
    () =>
      jobs.filter(
        (job) =>
          ACTIVE.has(job.status) ||
          job.status === "failed" ||
          job.status === "interrupted"
      ),
    [jobs]
  );

  const act = useCallback((jobId: string, promise: Promise<unknown>) => {
    setActionErrors((previous) => {
      const next = { ...previous };
      delete next[jobId];
      return next;
    });
    void promise.catch((error: unknown) =>
      setActionErrors((previous) => ({
        ...previous,
        [jobId]: error instanceof Error ? error.message : String(error),
      }))
    );
  }, []);

  if (visible.length === 0) return null;

  return (
    <section className="provider-job-group">
      <header className="provider-job-group__header">
        <h2>{t("provider_jobs_title")}</h2>
        <span className="provider-job-group__count">{visible.length}</span>
      </header>
      <div className="provider-job-group__list">
        {visible.map((job) => {
          const active = ACTIVE.has(job.status);
          const isPaused = job.status === "paused";
          const isCancelling = job.status === "cancelling";
          const progress =
            job.totalBytes && job.totalBytes > 0
              ? Math.max(0, Math.min(1, job.processedBytes / job.totalBytes))
              : null;
          const eta = formatEta(job.etaSeconds);
          const canPause =
            job.canPause &&
            !isCancelling &&
            (job.status === "running" || isPaused);
          const canCancel = job.canCancel && !isCancelling && active;

          return (
            <article
              key={job.id}
              className="provider-job-group__job"
              data-status={job.status}
            >
              <div className="provider-job-group__icon" aria-hidden>
                {job.status === "failed" || job.status === "interrupted" ? (
                  <XCircleIcon size={20} />
                ) : job.status === "running" ? (
                  <DownloadIcon size={20} />
                ) : isPaused ? (
                  <PauseIcon size={20} />
                ) : (
                  <SyncIcon size={20} />
                )}
              </div>
              <div className="provider-job-group__body">
                <div className="provider-job-group__title-row">
                  <strong>{job.title}</strong>
                  <span className="provider-job-group__status">
                    {jobLabel(job, t)}
                  </span>
                </div>
                <div
                  className="provider-job-group__destination"
                  title={job.destination}
                >
                  {job.destination}
                </div>
                <div className="provider-job-group__progress-bar">
                  <div
                    className={`provider-job-group__progress-fill ${
                      progress === null
                        ? "provider-job-group__progress-fill--indeterminate"
                        : ""
                    }`}
                    style={
                      progress === null
                        ? undefined
                        : { width: `${progress * 100}%` }
                    }
                  />
                </div>
                <div className="provider-job-group__meta">
                  <span>
                    {formatBytes(job.processedBytes)}
                    {job.totalBytes !== null
                      ? ` / ${formatBytes(job.totalBytes)}`
                      : ""}
                    {progress !== null
                      ? ` · ${Math.round(progress * 100)}%`
                      : ""}
                  </span>
                  <span>
                    {job.status === "running" &&
                    job.speedBytesPerSecond !== null
                      ? `${formatBytes(job.speedBytesPerSecond)}/s`
                      : ""}
                    {eta ? ` · ${t("provider_job_eta", { time: eta })}` : ""}
                  </span>
                </div>
                {job.error && (
                  <p className="provider-job-group__error">{job.error}</p>
                )}
              </div>
              <div className="provider-job-group__actions">
                {canPause && (
                  <Button
                    theme="outline"
                    className="provider-job-group__button"
                    onClick={() =>
                      act(
                        job.id,
                        isPaused
                          ? window.electron.resumePluginProviderJob(job.id)
                          : window.electron.pausePluginProviderJob(job.id)
                      )
                    }
                  >
                    {isPaused ? (
                      <PlayIcon size={14} />
                    ) : (
                      <PauseIcon size={14} />
                    )}
                    {isPaused ? t("resume") : t("pause")}
                  </Button>
                )}
                {canCancel && (
                  <Button
                    theme="outline"
                    className="provider-job-group__button"
                    onClick={() =>
                      act(
                        job.id,
                        window.electron.cancelPluginProviderJob(job.id)
                      )
                    }
                  >
                    <XCircleIcon size={14} />
                    {t("cancel")}
                  </Button>
                )}
                {job.status === "interrupted" && (
                  <Button
                    theme="outline"
                    className="provider-job-group__button"
                    onClick={() =>
                      act(
                        job.id,
                        window.electron.retryPluginProviderJob(job.id)
                      )
                    }
                  >
                    {t("provider_job_retry")}
                  </Button>
                )}
                {job.status === "failed" || job.status === "interrupted" ? (
                  <Button
                    theme="outline"
                    className="provider-job-group__button"
                    onClick={() => onDismiss(job.id)}
                  >
                    {t("provider_job_dismiss")}
                  </Button>
                ) : null}
                {actionErrors[job.id] && (
                  <p className="provider-job-group__error" role="alert">
                    {actionErrors[job.id]}
                  </p>
                )}
                {isCancelling && (
                  <span className="provider-job-group__waiting">
                    <ClockIcon size={14} />
                    {t("provider_job_waiting_provider")}
                  </span>
                )}
                {job.fileCount > 0 && (
                  <span className="provider-job-group__files">
                    {t("provider_job_files", { count: job.fileCount })}
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
