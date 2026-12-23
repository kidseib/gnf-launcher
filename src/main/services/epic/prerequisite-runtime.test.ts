import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { executeManagedLegendary } from "./legendary-managed-runtime.js";
import {
  epicPrerequisiteSupervisorArguments,
  epicPrerequisiteSupervisorCommand,
  epicPrerequisiteSupervisorPayload,
  runElevatedEpicPrerequisite,
} from "./prerequisite-runtime.js";
import { deferred } from "./store-test-helpers.js";
import {
  EPIC_PREREQUISITE_JOB_FILE,
  EPIC_PREREQUISITE_JOB_SOURCE,
  EPIC_PREREQUISITE_PAYLOAD_FILE,
} from "./windows-process-job.js";

const powershell = path.win32.join(
  process.env.SystemRoot || String.raw`C:\Windows`,
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe"
);
const supervised = async (args: string[], cancellation: string) => {
  const directory = path.dirname(cancellation);
  await fs.writeFile(
    path.join(directory, EPIC_PREREQUISITE_JOB_FILE),
    EPIC_PREREQUISITE_JOB_SOURCE
  );
  await fs.writeFile(
    path.join(directory, EPIC_PREREQUISITE_PAYLOAD_FILE),
    epicPrerequisiteSupervisorPayload(process.execPath, args, cancellation)
  );
  return executeManagedLegendary(
    powershell,
    epicPrerequisiteSupervisorArguments(directory),
    os.tmpdir(),
    { signal: new AbortController().signal }
  );
};

test("prerequisite supervisor avoids encoded commands, execution policy and double quotes", () => {
  const directory = String.raw`C:\Users\O'Brien\AppData\Local\Temp\hydra`;
  const command = epicPrerequisiteSupervisorCommand(directory);
  assert.equal(command.includes('"'), false);
  assert.equal(/EncodedCommand|ExecutionPolicy|Bypass/.test(command), false);
  assert.ok(
    command.includes(
      String.raw`'C:\Users\O''Brien\AppData\Local\Temp\hydra\job.cs'`
    )
  );
  assert.ok(command.includes("job.json"));
  const args = epicPrerequisiteSupervisorArguments(directory);
  assert.deepEqual(args.slice(0, 3), [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
  ]);
  assert.equal(args.at(-1), command);
});

test(
  "Windows prerequisite job waits for descendants after the installer parent exits",
  { skip: process.platform !== "win32" },
  async (t) => {
    const directory = await fs.mkdtemp(
      path.join(os.tmpdir(), "hydra-prerequisite-job-")
    );
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const file = path.join(directory, "finished");
    const child = `setTimeout(() => { require('node:fs').writeFileSync(${JSON.stringify(file)}, 'complete'); }, 300)`;
    await supervised(
      [
        "-e",
        `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore', detached: true }).unref()`,
      ],
      path.join(directory, "cancel")
    );
    assert.equal(await fs.readFile(file, "utf8"), "complete");
  }
);

test(
  "Windows prerequisite cancellation stops an orphaned descendant before returning",
  { skip: process.platform !== "win32" },
  async (t) => {
    const directory = await fs.mkdtemp(
      path.join(os.tmpdir(), "hydra-prerequisite-job-")
    );
    const cancellation = path.join(directory, "cancel");
    const file = path.join(directory, "child-pid");
    const child = `require('node:fs').writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000)`;
    const operation = supervised(
      [
        "-e",
        `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'ignore', detached: true }).unref()`,
      ],
      cancellation
    );
    t.after(async () => {
      await fs.writeFile(cancellation, "cancel");
      await operation.catch(() => undefined);
      await fs.rm(directory, { recursive: true, force: true });
    });
    const deadline = Date.now() + 15_000;
    let pid: number | undefined;
    while (!pid && Date.now() < deadline) {
      pid = await fs.readFile(file, "utf8").then(Number, () => undefined);
      if (!pid) await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.ok(pid, "the supervised descendant started");
    await fs.writeFile(cancellation, "cancel");
    await operation;
    assert.throws(() => process.kill(pid!, 0), { code: "ESRCH" });
  }
);

test("UAC cancellation signals the supervisor and keeps the launcher alive until it exits", async () => {
  const controller = new AbortController();
  const ready = deferred<string>();
  const exited = deferred<void>();
  let completed = false;
  const operation = runElevatedEpicPrerequisite(
    process.execPath,
    [],
    controller.signal,
    async (_binary, args, _directory, options) => {
      assert.deepEqual(args.slice(0, 3), [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
      ]);
      const launcher = args.at(-1)!;
      assert.equal(
        /EncodedCommand|ExecutionPolicy|Bypass/.test(launcher),
        false,
        "the elevated launcher avoids flags antivirus heuristics look for"
      );
      const rawJobJson = /ReadAllText\(''(.*)''\)/.exec(launcher)![1];
      const jobJsonPath = rawJobJson
        .replaceAll("''", "'")
        .replaceAll("''", "'");
      const payload = JSON.parse(await fs.readFile(jobJsonPath, "utf8"));
      await fs.access(
        path.join(path.dirname(jobJsonPath), EPIC_PREREQUISITE_JOB_FILE)
      );
      ready.resolve(payload.cancellation);
      await exited.promise;
      assert.equal(
        options.signal.aborted,
        false,
        "the broker launcher is never killed to cancel the elevated job"
      );
      return { stdout: "", stderr: "" };
    }
  ).finally(() => {
    completed = true;
  });
  const cancellation = await ready.promise;
  controller.abort();
  for (
    let tries = 0;
    tries < 100 &&
    !(await fs.access(cancellation).then(
      () => true,
      () => false
    ));
    tries++
  )
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await fs.readFile(cancellation, "utf8"), "cancel");
  assert.equal(completed, false);
  exited.resolve();
  await assert.rejects(operation, { code: "operation-cancelled" });
  await assert.rejects(fs.access(cancellation), { code: "ENOENT" });
});
