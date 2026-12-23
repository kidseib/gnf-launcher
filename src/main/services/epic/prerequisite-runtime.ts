import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { EPIC_PREREQUISITE_TIMEOUT_MS } from "./constants.js";
import {
  EpicManagedError,
  executeManagedLegendary,
} from "./legendary-managed-runtime.js";

import {
  EPIC_PREREQUISITE_JOB_FILE,
  EPIC_PREREQUISITE_JOB_SOURCE,
  EPIC_PREREQUISITE_PAYLOAD_FILE,
  epicPrerequisiteElevatedArgumentList,
  epicPrerequisiteSupervisorPayload,
} from "./windows-process-job.js";
export {
  epicPrerequisiteSupervisorArguments,
  epicPrerequisiteSupervisorCommand,
  epicPrerequisiteSupervisorPayload,
  quoteWindowsEpicArgument,
} from "./windows-process-job.js";

const WINDOWS_SUCCESS_EXIT_CODES = [0, 3010, 1641];

export async function runElevatedEpicPrerequisite(
  executable: string,
  args: string[],
  signal: AbortSignal,
  execute = executeManagedLegendary
) {
  if (signal.aborted) throw new EpicManagedError("operation-cancelled");
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "hydra-epic-prerequisite-")
  );
  await fs.chmod(directory, 0o700);
  const cancellation = path.join(directory, "cancel");
  const powershell = path.win32.join(
    process.env.SystemRoot || String.raw`C:\Windows`,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe"
  );
  await fs.writeFile(
    path.join(directory, EPIC_PREREQUISITE_JOB_FILE),
    EPIC_PREREQUISITE_JOB_SOURCE,
    { mode: 0o600, flag: "wx" }
  );
  await fs.writeFile(
    path.join(directory, EPIC_PREREQUISITE_PAYLOAD_FILE),
    epicPrerequisiteSupervisorPayload(executable, args, cancellation),
    { mode: 0o600, flag: "wx" }
  );
  const argumentList = epicPrerequisiteElevatedArgumentList(directory);
  const launcher = `$ErrorActionPreference = 'Stop'
try {
  $epicSupervisor = Start-Process -FilePath '${powershell.replaceAll("'", "''")}' -ArgumentList '${argumentList.replaceAll("'", "''")}' -Verb RunAs -PassThru -Wait -WindowStyle Hidden
  if ($null -eq $epicSupervisor.ExitCode) { exit 1 }
  exit $epicSupervisor.ExitCode
} catch { exit 1 }
`;
  let cancellationReason: EpicManagedError | undefined;
  let cancelWrite: Promise<void> | undefined;
  const cancel = (reason: EpicManagedError) => {
    cancellationReason ??= reason;
    cancelWrite ??= fs.writeFile(cancellation, "cancel", { mode: 0o600 });
    void cancelWrite.catch(() => undefined);
  };
  const abort = () => cancel(new EpicManagedError("operation-cancelled"));
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  const timeout = setTimeout(
    () => cancel(new EpicManagedError("timeout")),
    EPIC_PREREQUISITE_TIMEOUT_MS
  );
  try {
    try {
      // Killing this unelevated launcher would abandon the UAC-brokered process.
      // Its close is awaited after the supervisor has stopped the entire job.
      await execute(
        powershell,
        ["-NoProfile", "-NonInteractive", "-Command", launcher],
        path.dirname(executable),
        {
          signal: new AbortController().signal,
          successExitCodes: WINDOWS_SUCCESS_EXIT_CODES,
        }
      );
    } catch (error) {
      if (!cancellationReason) throw error;
    }
    await cancelWrite;
    if (cancellationReason) throw cancellationReason;
    return true;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
    await cancelWrite?.catch(() => undefined);
    await fs.rm(directory, { recursive: true, force: true });
  }
}
