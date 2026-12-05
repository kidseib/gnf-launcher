import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

import { ProviderJobService } from "./provider-jobs.js";

const directories: string[] = [];

const makeService = async (now: () => number = Date.now) => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "gnf-jobs-"));
  directories.push(directory);
  const updates: string[] = [];
  const service = new ProviderJobService({
    storagePath: path.join(directory, "jobs.json"),
    now,
    onUpdated: (job) => updates.push(`${job.id}:${job.status}`),
  });
  return { service, updates, directory };
};

const createJob = (service: ProviderJobService, canPause = true) =>
  service.create({
    pluginId: "gg.gamesnotfound.gog",
    providerId: "gg.gamesnotfound.gog.library",
    shop: "custom",
    objectId: "gog-123",
    title: "Fixture Game",
    action: "install",
    destination: path.join(os.tmpdir(), "fixture-game"),
    canPause,
  });

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => fsp.rm(directory, { recursive: true, force: true }))
  );
});

test("derives speed and ETA from real byte progress", async () => {
  let clock = 1_000;
  const { service } = await makeService(() => clock);
  const job = await createJob(service);
  await service.start(job.id);

  await service.reportProgress(job.id, {
    phase: "downloading",
    processedBytes: 100,
    totalBytes: 1_000,
  });
  assert.equal((await service.get(job.id))?.speedBytesPerSecond, null);

  clock += 1_000;
  await service.reportProgress(job.id, {
    phase: "downloading",
    processedBytes: 300,
    totalBytes: 1_000,
  });
  const updated = await service.get(job.id);
  assert.equal(updated?.speedBytesPerSecond, 200);
  assert.equal(updated?.etaSeconds, 4);
  assert.equal(updated?.processedBytes, 300);

  await assert.rejects(
    service.reportProgress(job.id, {
      phase: "downloading",
      processedBytes: 200,
      totalBytes: 1_000,
    }),
    /progress-regressed/
  );
  await assert.rejects(
    service.reportProgress(job.id, {
      phase: "downloading",
      processedBytes: 1_200,
      totalBytes: 1_000,
    }),
    /progress-over-total/
  );
});

test("persists progress and marks an outstanding job interrupted", async () => {
  const destination = path.join(os.tmpdir(), "fixture-restart");
  const { service, directory } = await makeService();
  const job = await service.create({
    pluginId: "gg.gamesnotfound.gog",
    providerId: "gg.gamesnotfound.gog.library",
    shop: "custom",
    objectId: "gog-456",
    title: "Restart Game",
    action: "install",
    destination,
    canPause: true,
  });
  await service.start(job.id);
  await service.reportProgress(job.id, {
    phase: "downloading",
    processedBytes: 55,
    totalBytes: 100,
  });
  await service.flush();

  const restarted = new ProviderJobService({
    storagePath: path.join(directory, "jobs.json"),
  });
  await restarted.initialize();
  const restored = await restarted.get(job.id);
  assert.equal(restored?.status, "interrupted");
  assert.equal(restored?.processedBytes, 55);
  assert.equal(restored?.totalBytes, 100);
  assert.equal(restored?.destination, destination);
  assert.match(restored?.error ?? "", /launcher stopped/);
});

test("cancels only through the supported states", async () => {
  const { service, updates } = await makeService();
  const job = await createJob(service);
  await service.start(job.id);

  assert.equal((await service.cancel(job.id)).status, "cancelling");
  assert.equal((await service.finishCancellation(job.id)).status, "cancelled");
  assert.equal((await service.get(job.id))?.status, "cancelled");
  assert.ok(updates.includes(`${job.id}:cancelling`));
  assert.ok(updates.includes(`${job.id}:cancelled`));

  const unstarted = await createJob(service);
  assert.equal((await service.cancel(unstarted.id)).status, "cancelled");

  await assert.rejects(
    service.fail(unstarted.id, "late failure"),
    /invalid:status/
  );
  assert.equal((await service.get(unstarted.id))?.status, "cancelled");
});

test("pause and resume are exposed only when the provider supports them", async () => {
  const { service } = await makeService();
  const job = await createJob(service, false);
  await service.start(job.id);
  await assert.rejects(service.pause(job.id), /pause-unsupported/);

  const pausable = await createJob(service, true);
  await service.start(pausable.id);
  assert.equal((await service.pause(pausable.id)).status, "paused");
  assert.equal((await service.resume(pausable.id)).status, "running");
});

test("validates the installed manifest and keeps plugin ownership", async () => {
  const { service } = await makeService();
  const job = await createJob(service);
  await service.start(job.id);

  assert.equal(
    (await service.statusForPlugin(job.id, "gg.gamesnotfound.gog")).status,
    "running"
  );
  await assert.rejects(
    service.statusForPlugin(job.id, "gg.other"),
    /job-not-found/
  );

  await assert.rejects(
    service.complete(job.id, {
      files: [{ path: "../escape", sizeBytes: 1 }],
    }),
    /file-path/
  );
  await assert.rejects(
    service.complete(job.id, {
      files: [{ path: "game/setup.exe", sizeBytes: 10 }],
      installedSizeInBytes: 5,
    }),
    /installed-size/
  );

  const completed = await service.complete(job.id, {
    files: [
      { path: "game/setup.exe", sizeBytes: 10 },
      { path: "game/data.bin", sizeBytes: 20 },
    ],
    installFolder: path.join(job.destination, "game"),
    installedSizeInBytes: 30,
  });
  assert.equal(completed.status, "completed");
  assert.equal(
    (await service.list()).find((entry) => entry.id === job.id)?.fileCount,
    2
  );
  assert.equal(completed.manifest?.files[0]?.path, "game/setup.exe");

  const versioned = await createJob(service);
  await service.start(versioned.id);
  const withVersion = await service.complete(versioned.id, {
    files: [{ path: "game/game.exe", sizeBytes: 10 }],
    version: "1.2.3",
  });
  assert.equal(withVersion.manifest?.version, "1.2.3");
});

test("marks active jobs interrupted when their plugin is disabled", async () => {
  const { service } = await makeService();
  const job = await createJob(service);
  await service.start(job.id);

  await service.markPluginJobsInterrupted("gg.gamesnotfound.gog");
  assert.equal((await service.get(job.id))?.status, "interrupted");
  await assert.rejects(
    service.fail(job.id, "host rejected after disable"),
    /invalid:status/
  );
  assert.equal((await service.get(job.id))?.status, "interrupted");
});
