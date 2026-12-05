/**
 * Home's download pill. Pure so the active filter and the 0–1 progress
 * assumption are covered without rendering the downloads page.
 */

export interface DownloadSummaryInput {
  /** `DownloadStatus` from the queue; only running states are counted. */
  status: string | null;
  /** 0–1, as the torrent/download client reports it. */
  progress: number | null;
}

export interface DownloadSummary {
  count: number;
  /** Average progress across counted downloads, rounded 0–100. */
  progress: number;
}

const RUNNING_STATUSES = new Set(["active", "waiting"]);

export const summarizeDownloads = (
  downloads: DownloadSummaryInput[]
): DownloadSummary => {
  const running = downloads.filter(
    (download) => download.status && RUNNING_STATUSES.has(download.status)
  );

  if (!running.length) return { count: 0, progress: 0 };

  const total = running.reduce((sum, download) => {
    const progress = Number.isFinite(download.progress)
      ? Math.min(1, Math.max(0, download.progress ?? 0))
      : 0;
    return sum + progress;
  }, 0);

  return {
    count: running.length,
    progress: Math.round((total / running.length) * 100),
  };
};
