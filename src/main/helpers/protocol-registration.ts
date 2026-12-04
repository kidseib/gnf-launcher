import os from "node:os";
import path from "node:path";

export const DEEP_LINK_PATTERN = /^hydralauncher:\/\//i;

/**
 * Windows may hand the URL to `argv` quoted (`"hydralauncher://run?..."`).
 * Parsing or comparing the raw argument would fail, so strip the quotes the
 * shell adds and keep the rest untouched.
 */
export const stripArgumentQuotes = (value: string) =>
  value.trim().replace(/^"+/, "").replace(/"+$/, "");

export const findDeepLinkArgument = (
  args: readonly (string | undefined)[]
): string | undefined => {
  for (const raw of args) {
    if (!raw) continue;

    const argument = stripArgumentQuotes(raw);
    if (DEEP_LINK_PATTERN.test(argument)) return argument;
  }

  return undefined;
};

/**
 * Windows paths must compare correctly regardless of the host running this
 * module (tests, or a Wine launch on Linux), so compare both separators in
 * the same form instead of relying on `path.resolve`/`path.sep`.
 */
const normalizedPath = (value: string) =>
  value.trim().replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();

const windowsAbsolutePathPattern = /^(?:[a-zA-Z]:[\\/]|\\\\)/;

export const isAbsoluteExecutablePath = (value: string) =>
  path.isAbsolute(value) || windowsAbsolutePathPattern.test(value.trim());

/**
 * electron-builder's portable target starts the app from an extracted copy in
 * a random temporary directory. That directory (and its executable) is removed
 * after the app exits, so anything persisted with it — protocol registration,
 * shortcut properties — breaks on the next launch. The portable launcher
 * exposes its real location through `PORTABLE_EXECUTABLE_FILE`.
 */
export const isTemporaryExecutablePath = (
  executablePath: string,
  temporaryRoots: readonly (string | undefined)[] = [os.tmpdir()]
) => {
  if (!executablePath) return false;

  const candidate = normalizedPath(executablePath);

  return temporaryRoots.some((root) => {
    if (!root) return false;

    const normalizedRoot = normalizedPath(root);

    return (
      candidate === normalizedRoot || candidate.startsWith(`${normalizedRoot}/`)
    );
  });
};

export interface ProtocolHandlerTarget {
  executablePath: string;
  /** Windows only: extra arguments registered before the URL. */
  args?: string[];
}

export type ProtocolHandlerResolution =
  | { target: ProtocolHandlerTarget; reason: "stable-executable" }
  | { target: null; reason: "temporary-executable" };

export interface ResolveProtocolHandlerInput {
  execPath: string;
  /** `PORTABLE_EXECUTABLE_FILE` or `APPIMAGE`; absent for an installed build. */
  stableExecutablePath?: string;
  temporaryRoots?: readonly (string | undefined)[];
}

/**
 * Deep links must outlive the current process. Windows registers the stable
 * executable (`PORTABLE_EXECUTABLE_FILE` for a portable launcher, `APPIMAGE`
 * on Linux) and refuses to register the temporary extraction path, which
 * would survive the exit as a dead handler.
 */
export const resolveProtocolHandlerTarget = ({
  execPath,
  stableExecutablePath,
  temporaryRoots,
}: ResolveProtocolHandlerInput): ProtocolHandlerResolution => {
  const stable =
    stableExecutablePath && isAbsoluteExecutablePath(stableExecutablePath)
      ? stableExecutablePath
      : execPath;

  if (
    stable === execPath &&
    isTemporaryExecutablePath(execPath, temporaryRoots)
  ) {
    return { target: null, reason: "temporary-executable" };
  }

  return { target: { executablePath: stable }, reason: "stable-executable" };
};
