import fsp from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import type { GameShop } from "@types";
import {
  normalizeProviderJobManifest,
  normalizeProviderJobProgress,
} from "../../../shared/plugins/provider-jobs.js";
import type {
  PluginProviderJob,
  PluginProviderJobAction,
  PluginProviderJobStatus,
  PluginProviderJobSummary,
} from "../../../shared/plugins/types.js";

const MAX_JOBS = 200;
const PROGRESS_PERSIST_DELAY_MS = 5_000;
const SPEED_SAMPLE_MIN_MS = 250;
const ETA_MAX_SECONDS = 30 * 24 * 60 * 60;

const ACTIVE_STATUSES = new Set<PluginProviderJobStatus>([
  "queued",
  "running",
  "paused",
  "cancelling",
]);

interface PersistedJobs {
  version: 1;
  jobs: PluginProviderJob[];
}

export interface ProviderJobServiceOptions {
  storagePath: string;
  now?: () => number;
  onUpdated?: (job: PluginProviderJobSummary) => void;
}

const toSummary = (job: PluginProviderJob): PluginProviderJobSummary => {
  const { manifest, ...rest } = job;
  return { ...rest, fileCount: manifest?.files.length ?? 0 };
};

const isFinished = (job: PluginProviderJob) => !ACTIVE_STATUSES.has(job.status);

const isSafeTitle = (value: string) =>
  value.trim().length > 0 && value.length <= 500;

const validateId = (value: unknown): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(value)) {
    throw new Error("plugin/provider-job-invalid:id");
  }
  return value;
};

const validateStatus = (value: unknown): PluginProviderJobStatus => {
  if (
    value !== "queued" &&
    value !== "running" &&
    value !== "paused" &&
    value !== "cancelling" &&
    value !== "cancelled" &&
    value !== "completed" &&
    value !== "failed" &&
    value !== "interrupted"
  ) {
    throw new Error("plugin/provider-job-invalid:status");
  }
  return value;
};

/**
 * Persists provider installation, update and uninstall jobs.
 *
 * Speed and ETA are always derived from byte deltas and wall-clock time; a
 * provider cannot hand the host a made-up speed. Byte progress is monotonic,
 * and an interrupted launcher run marks outstanding jobs interrupted instead
 * of pretending they are still running.
 */
export class ProviderJobService {
  private readonly storagePath: string;
  private readonly now: () => number;
  private readonly onUpdated?: (job: PluginProviderJobSummary) => void;
  private jobs = new Map<string, PluginProviderJob>();
  private loaded: Promise<void> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private persistTimer: NodeJS.Timeout | null = null;
  private readonly samples = new Map<string, { at: number; bytes: number }>();

  constructor(options: ProviderJobServiceOptions) {
    this.storagePath = options.storagePath;
    this.now = options.now ?? Date.now;
    this.onUpdated = options.onUpdated;
  }

  private timestamp() {
    return new Date(this.now()).toISOString();
  }

  async initialize(): Promise<void> {
    if (this.loaded) return this.loaded;
    this.loaded = this.load();
    return this.loaded;
  }

  private async load() {
    let persisted: PersistedJobs | null = null;
    try {
      const raw = await fsp.readFile(this.storagePath, "utf8");
      const parsed = JSON.parse(raw) as PersistedJobs;
      if (
        parsed?.version === 1 &&
        Array.isArray(parsed.jobs) &&
        parsed.jobs.length <= MAX_JOBS
      ) {
        persisted = parsed;
      }
    } catch {
      persisted = null;
    }

    for (const job of persisted?.jobs ?? []) {
      try {
        if (
          !job ||
          typeof job !== "object" ||
          validateId(job.id) !== job.id ||
          validateId(job.pluginId) !== job.pluginId ||
          validateId(job.providerId) !== job.providerId
        ) {
          continue;
        }
        this.jobs.set(job.id, {
          ...job,
          status: validateStatus(job.status),
          manifest: job.manifest
            ? normalizeProviderJobManifest(job.manifest)
            : null,
        });
      } catch {
        // A corrupt entry is dropped; one bad record must not block startup.
      }
    }

    // A new launcher process owns no provider callbacks, so an outstanding
    // job cannot be running. Preserve its real progress and mark it interrupted.
    let changed = false;
    for (const job of this.jobs.values()) {
      if (ACTIVE_STATUSES.has(job.status)) {
        job.status = "interrupted";
        job.error =
          "The launcher stopped before this job finished. Retry it to continue.";
        job.speedBytesPerSecond = null;
        job.etaSeconds = null;
        job.finishedAt = this.timestamp();
        job.updatedAt = job.finishedAt;
        changed = true;
      }
    }

    if (changed) await this.schedulePersist(true);
  }

  private async ensureLoaded() {
    await this.initialize();
  }

  private sortedJobs() {
    return [...this.jobs.values()].sort((left, right) => {
      const leftActive = ACTIVE_STATUSES.has(left.status) ? 0 : 1;
      const rightActive = ACTIVE_STATUSES.has(right.status) ? 0 : 1;
      if (leftActive !== rightActive) return leftActive - rightActive;
      return right.createdAt.localeCompare(left.createdAt);
    });
  }

  async list(): Promise<PluginProviderJobSummary[]> {
    await this.ensureLoaded();
    return this.sortedJobs().map(toSummary);
  }

  async get(id: string): Promise<PluginProviderJob | null> {
    await this.ensureLoaded();
    return this.jobs.get(validateId(id)) ?? null;
  }

  async create({
    pluginId,
    providerId,
    shop,
    objectId,
    title,
    action,
    destination,
    canPause,
  }: {
    pluginId: string;
    providerId: string;
    shop: GameShop;
    objectId: string;
    title: string;
    action: PluginProviderJobAction;
    destination: string;
    canPause: boolean;
  }): Promise<PluginProviderJob> {
    await this.ensureLoaded();
    if (!isSafeTitle(title)) {
      throw new Error("plugin/provider-job-invalid:title");
    }
    if (!path.isAbsolute(destination) || destination.includes("\0")) {
      throw new Error("plugin/provider-job-invalid:destination");
    }

    const timestamp = this.timestamp();
    const job: PluginProviderJob = {
      id: randomUUID(),
      pluginId: validateId(pluginId),
      providerId: validateId(providerId),
      shop,
      objectId: validateId(objectId),
      title: title.trim(),
      action,
      status: "queued",
      destination: path.normalize(destination),
      phase: "queued",
      processedBytes: 0,
      totalBytes: null,
      speedBytesPerSecond: null,
      etaSeconds: null,
      canPause,
      canCancel: true,
      error: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      startedAt: null,
      finishedAt: null,
      manifest: null,
    };

    this.jobs.set(job.id, job);
    this.prune();
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async start(id: string): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (job.status !== "queued") {
      throw new Error("plugin/provider-job-invalid:status");
    }
    job.status = "running";
    job.phase = "starting";
    job.startedAt = this.timestamp();
    job.updatedAt = job.startedAt;
    this.samples.delete(job.id);
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async reportProgress(id: string, raw: unknown): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (job.status !== "running") {
      throw new Error("plugin/provider-job-not-running");
    }
    const progress = normalizeProviderJobProgress(raw);
    if (progress.processedBytes < job.processedBytes) {
      throw new Error("plugin/provider-job-progress-regressed");
    }

    if (
      progress.totalBytes !== null &&
      progress.processedBytes > progress.totalBytes
    ) {
      throw new Error("plugin/provider-job-invalid:progress-over-total");
    }

    const now = this.now();
    const previous = this.samples.get(job.id);
    const nextTotal = progress.totalBytes ?? job.totalBytes;

    if (
      previous &&
      progress.processedBytes > previous.bytes &&
      now - previous.at >= SPEED_SAMPLE_MIN_MS
    ) {
      const speed =
        (progress.processedBytes - previous.bytes) /
        ((now - previous.at) / 1_000);
      job.speedBytesPerSecond = speed;
      if (
        nextTotal !== null &&
        nextTotal > progress.processedBytes &&
        speed > 0
      ) {
        const eta = (nextTotal - progress.processedBytes) / speed;
        job.etaSeconds =
          Number.isFinite(eta) && eta <= ETA_MAX_SECONDS
            ? Math.ceil(eta)
            : null;
      } else {
        job.etaSeconds = null;
      }
    }

    this.samples.set(job.id, { at: now, bytes: progress.processedBytes });
    job.processedBytes = progress.processedBytes;
    job.totalBytes = nextTotal;
    job.phase = progress.phase;
    job.updatedAt = new Date(now).toISOString();
    await this.schedulePersist(false);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async complete(id: string, rawManifest: unknown): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (job.status !== "running") {
      throw new Error("plugin/provider-job-not-running");
    }
    // Validate first: an invalid manifest must leave the running job intact.
    const manifest = normalizeProviderJobManifest(rawManifest);
    job.status = "completed";
    job.phase = "complete";
    job.manifest = manifest;
    job.speedBytesPerSecond = null;
    job.etaSeconds = null;
    job.finishedAt = this.timestamp();
    job.updatedAt = job.finishedAt;
    this.samples.delete(id);
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async fail(id: string, message: string): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (isFinished(job) && job.status !== "interrupted") {
      throw new Error("plugin/provider-job-invalid:status");
    }
    job.status = "failed";
    job.phase = "failed";
    job.error = message.slice(0, 2_000) || "The provider job failed.";
    job.speedBytesPerSecond = null;
    job.etaSeconds = null;
    job.finishedAt = this.timestamp();
    job.updatedAt = job.finishedAt;
    this.samples.delete(id);
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async cancel(id: string): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (job.status === "queued") {
      job.status = "cancelled";
      job.phase = "cancelled";
      job.finishedAt = this.timestamp();
    } else if (job.status === "running" || job.status === "paused") {
      job.status = "cancelling";
      job.phase = "cancelling";
    } else if (job.status !== "cancelling") {
      throw new Error("plugin/provider-job-invalid:status");
    }
    job.updatedAt = this.timestamp();
    job.speedBytesPerSecond = null;
    job.etaSeconds = null;
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async finishCancellation(id: string): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (job.status === "cancelled") return job;
    if (job.status !== "cancelling") {
      throw new Error("plugin/provider-job-invalid:status");
    }
    job.status = "cancelled";
    job.phase = "cancelled";
    job.finishedAt = this.timestamp();
    job.updatedAt = job.finishedAt;
    job.speedBytesPerSecond = null;
    job.etaSeconds = null;
    this.samples.delete(id);
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async pause(id: string): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (!job.canPause) {
      throw new Error("plugin/provider-job-pause-unsupported");
    }
    if (job.status !== "running") {
      throw new Error("plugin/provider-job-invalid:status");
    }
    job.status = "paused";
    job.phase = "paused";
    job.updatedAt = this.timestamp();
    job.speedBytesPerSecond = null;
    job.etaSeconds = null;
    this.samples.delete(id);
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async resume(id: string): Promise<PluginProviderJob> {
    const job = await this.requireJob(id);
    if (job.status !== "paused") {
      throw new Error("plugin/provider-job-invalid:status");
    }
    job.status = "running";
    job.phase = "downloading";
    job.updatedAt = this.timestamp();
    this.samples.delete(id);
    await this.schedulePersist(true);
    this.onUpdated?.(toSummary(job));
    return job;
  }

  async markPluginJobsInterrupted(pluginId: string): Promise<void> {
    await this.ensureLoaded();
    let changed = false;
    for (const job of this.jobs.values()) {
      if (job.pluginId !== pluginId) continue;
      if (!ACTIVE_STATUSES.has(job.status) && job.status !== "interrupted") {
        continue;
      }
      if (job.status === "interrupted") continue;
      job.status = "interrupted";
      job.error =
        "The plugin was disabled before this job finished. Retry it after enabling the plugin.";
      job.speedBytesPerSecond = null;
      job.etaSeconds = null;
      job.finishedAt = this.timestamp();
      job.updatedAt = job.finishedAt;
      changed = true;
      this.onUpdated?.(toSummary(job));
    }
    if (changed) await this.schedulePersist(true);
  }

  /** Only the provider that owns a job may read its status. */
  async statusForPlugin(
    id: string,
    pluginId: string
  ): Promise<{
    status: PluginProviderJobStatus;
    canPause: boolean;
    error: string | null;
  }> {
    const job = await this.get(id);
    if (!job || job.pluginId !== pluginId) {
      throw new Error("plugin/provider-job-not-found");
    }
    return {
      status: job.status,
      canPause: job.canPause && job.status === "running",
      error: job.error,
    };
  }

  async dismiss(id: string): Promise<void> {
    const job = await this.requireJob(id);
    if (!isFinished(job)) {
      throw new Error("plugin/provider-job-invalid:status");
    }
    this.jobs.delete(job.id);
    await this.schedulePersist(true);
  }

  async flush(): Promise<void> {
    await this.schedulePersist(true);
    await this.writeChain;
  }

  private async requireJob(id: string) {
    await this.ensureLoaded();
    const job = this.jobs.get(validateId(id));
    if (!job) throw new Error("plugin/provider-job-not-found");
    return job;
  }

  private prune() {
    if (this.jobs.size <= MAX_JOBS) return;
    const finished = this.sortedJobs().filter(isFinished).reverse();
    for (const job of finished) {
      if (this.jobs.size <= MAX_JOBS) break;
      this.jobs.delete(job.id);
    }
  }

  private schedulePersist(immediate: boolean): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!immediate) {
      this.persistTimer = setTimeout(() => {
        this.persistTimer = null;
        void this.persist();
      }, PROGRESS_PERSIST_DELAY_MS);
      this.persistTimer.unref?.();
      return this.writeChain;
    }
    return this.persist();
  }

  private persist(): Promise<void> {
    const payload: PersistedJobs = {
      version: 1,
      jobs: [...this.jobs.values()],
    };
    const serialized = JSON.stringify(payload);
    const temporary = `${this.storagePath}.tmp-${process.pid}-${Date.now()}`;

    this.writeChain = this.writeChain
      .catch(() => undefined)
      .then(async () => {
        await fsp.mkdir(path.dirname(this.storagePath), { recursive: true });
        await fsp.writeFile(temporary, serialized, "utf8");
        try {
          // Prefer the atomic replace. Some Windows filesystems refuse it
          // over an existing file, so fall back to a copy only then.
          await fsp.rename(temporary, this.storagePath);
        } catch {
          await fsp.copyFile(temporary, this.storagePath);
          await fsp.rm(temporary, { force: true });
        }
      })
      .catch(() => {
        // Job status must survive a transient disk error next time it changes.
      });

    return this.writeChain;
  }
}
