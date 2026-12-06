// Electron-builder writes app.asar from a stream but does not await the
// stream's "finish" event. A fast local `--dir` build can therefore exit while
// the archive is still being flushed, leaving the tail of app.asar corrupt and
// producing an ASAR Integrity Violation on first launch. Keep the packaging
// process alive until the declared archive size is present and every embedded
// per-file hash matches the bytes on disk.
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { readAsarHeader } = require("app-builder-lib/out/asar/asar");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const collectPackedFiles = (header) => {
  const files = [];
  const stack = [[header.files ?? {}, ""]];
  while (stack.length > 0) {
    const [entries, prefix] = stack.pop();
    for (const [name, entry] of Object.entries(entries)) {
      const filePath = prefix ? `${prefix}/${name}` : name;
      if (entry.files) {
        stack.push([entry.files, filePath]);
      } else if (entry.offset !== undefined && !entry.unpacked) {
        files.push({
          path: filePath,
          offset: Number(entry.offset),
          size: entry.size ?? 0,
          integrity: entry.integrity?.hash,
        });
      }
    }
  }
  return files;
};

const inspect = async (archive) => {
  const stat = await fs.stat(archive);
  const { header, size } = await readAsarHeader(archive);
  const parsed = JSON.parse(header);
  const files = collectPackedFiles(parsed);
  const payloadSize = files.reduce(
    (maximum, file) => Math.max(maximum, file.offset + file.size),
    0
  );
  return {
    stat,
    headerSize: size,
    payloadSize,
    expectedSize: 8 + size + payloadSize,
    files,
  };
};

const verifyContents = async (archive, snapshot) => {
  const bytes = await fs.readFile(archive);
  const dataStart = 8 + snapshot.headerSize;
  const mismatches = [];
  for (const file of snapshot.files) {
    if (!file.integrity) continue;
    const actual = crypto
      .createHash("sha256")
      .update(
        bytes.subarray(
          dataStart + file.offset,
          dataStart + file.offset + file.size
        )
      )
      .digest("hex");
    if (actual !== file.integrity) {
      mismatches.push({ path: file.path, expected: file.integrity, actual });
      if (mismatches.length >= 8) break;
    }
  }
  return {
    ok: mismatches.length === 0,
    checked: snapshot.files.filter((file) => file.integrity).length,
    mismatches,
    bytesRead: bytes.length,
  };
};

const ensureAppAsarComplete = async (
  archive,
  { timeoutMs = 120_000, settleMs = 750 } = {}
) => {
  const deadline = Date.now() + timeoutMs;
  let lastSize = -1;
  let stableSince = 0;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const snapshot = await inspect(archive);
      if (snapshot.stat.size < snapshot.expectedSize) {
        lastSize = snapshot.stat.size;
        stableSince = 0;
        await delay(250);
        continue;
      }

      if (snapshot.stat.size !== lastSize) {
        lastSize = snapshot.stat.size;
        stableSince = Date.now();
        await delay(250);
        continue;
      }

      if (stableSince === 0) {
        stableSince = Date.now();
      }
      if (Date.now() - stableSince < settleMs) {
        await delay(250);
        continue;
      }

      const result = await verifyContents(archive, snapshot);
      if (result.ok) {
        return {
          archive,
          bytes: snapshot.stat.size,
          files: result.checked,
        };
      }
      lastError = new Error(
        `app.asar contains ${result.mismatches.length} file integrity mismatch(es): ` +
          result.mismatches
            .map(
              (entry) =>
                `${entry.path} expected ${entry.expected}, got ${entry.actual}`
            )
            .join("; ")
      );
    } catch (error) {
      lastError = error;
    }
    await delay(500);
  }

  throw new Error(
    `app.asar did not finish writing or failed integrity verification within ` +
      `${Math.round(timeoutMs / 1000)}s: ${archive}` +
      (lastError ? `\n${lastError.message}` : "")
  );
};

module.exports = {
  collectPackedFiles,
  ensureAppAsarComplete,
  inspect,
  verifyContents,
};
