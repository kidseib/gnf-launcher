/**
 * Portable builds are unpacked into a random `%TEMP%` directory by
 * electron-builder's portable wrapper. The wrapper normally removes it on a
 * clean exit, but a test harness that force-stops the launcher leaves it
 * behind. These helpers identify only launcher-bearing extraction directories
 * and remove only the ones created during the current test run.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const EXTRACTION_NAME = /^(?:3N[0-9A-Za-z]+|ns[0-9A-Za-z]+\.tmp)$/;
const LAUNCHER_NAME = "GNF Launcher.exe";

const isLauncherExtraction = (directory) => {
  try {
    return (
      EXTRACTION_NAME.test(path.basename(directory)) &&
      fs.statSync(path.join(directory, LAUNCHER_NAME)).isFile()
    );
  } catch {
    return false;
  }
};

/** Names of top-level temp directories that contain this launcher. */
export const listPortableExtractions = (root = os.tmpdir()) => {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(root, entry.name))
      .filter(isLauncherExtraction)
      .map((directory) => path.basename(directory))
      .sort();
  } catch {
    return [];
  }
};

/** Record the pre-test state so an existing copy is never removed. */
export const snapshotPortableExtractions = (root = os.tmpdir()) =>
  new Set(listPortableExtractions(root));

/**
 * Remove only extraction directories created after `snapshot`. A Windows file
 * lock can outlive the process for a moment, so retry briefly and report what
 * could not be removed instead of deleting anything else.
 */
export const cleanupNewPortableExtractions = async (
  snapshot,
  { root = os.tmpdir(), retries = 40, delayMs = 250 } = {}
) => {
  const candidates = listPortableExtractions(root).filter(
    (name) => !snapshot.has(name)
  );
  const removed = [];
  const remaining = [];

  for (const name of candidates) {
    const directory = path.join(root, name);
    let done = false;
    for (let attempt = 0; attempt < retries && !done; attempt += 1) {
      try {
        fs.rmSync(directory, { recursive: true, force: true });
        done = !fs.existsSync(directory);
      } catch {
        // The child process may still be releasing a mapped DLL.
      }
      if (!done && attempt + 1 < retries) await delay(delayMs);
    }
    (done ? removed : remaining).push(name);
  }

  return { removed, remaining };
};
