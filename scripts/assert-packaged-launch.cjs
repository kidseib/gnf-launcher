// Post-build guard for the Windows package. It fails the build when the
// executable's embedded app.asar hash does not match, when any packed file is
// corrupt, or when the packaged launcher cannot create its renderer.
const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { readAsarHeader } = require("app-builder-lib/out/asar/asar");
const ResEdit = require("resedit");
const { inspect, verifyContents } = require("./verify-app-asar.cjs");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const tail = (value, length = 4_000) =>
  value.length > length ? value.slice(-length) : value;

const locate = async (outputDir) => {
  const candidates = [
    path.join(outputDir, "win-unpacked", "GNF Launcher.exe"),
    path.join(outputDir, "GNF Launcher.exe"),
  ];
  for (const candidate of candidates) {
    try {
      if ((await fs.stat(candidate)).isFile()) return candidate;
    } catch {
      /* try the next layout */
    }
  }
  throw new Error(
    `Packaged Windows executable not found. Looked in:\n${candidates.join("\n")}`
  );
};

const readEmbeddedAsarHashes = async (executable) => {
  const buffer = await fs.readFile(executable);
  const nt = ResEdit.NtExecutable.from(buffer);
  const resources = ResEdit.NtExecutableResource.from(nt);
  const entry = resources.entries.find(
    (candidate) =>
      candidate.type === "INTEGRITY" && candidate.id === "ELECTRONASAR"
  );
  if (!entry) {
    throw new Error(
      `Packaged executable has no INTEGRITY/ELECTRONASAR resource: ${executable}`
    );
  }
  return JSON.parse(Buffer.from(entry.bin).toString("utf8"));
};

const staticCheck = async (executable) => {
  const resources = path.join(path.dirname(executable), "resources");
  const archive = path.join(resources, "app.asar");
  const embedded = await readEmbeddedAsarHashes(executable);
  const { header } = await readAsarHeader(archive);
  const actualHeaderHash = crypto
    .createHash("sha256")
    .update(header)
    .digest("hex");
  const entry = embedded.find(
    (candidate) =>
      path.win32.normalize(candidate.file) ===
      path.win32.normalize(path.join("resources", "app.asar"))
  );
  if (!entry) {
    throw new Error(
      `INTEGRITY/ELECTRONASAR has no entry for resources\\app.asar: ${archive}`
    );
  }
  if (entry.value !== actualHeaderHash) {
    throw new Error(
      `ASAR header hash mismatch before launch. Embedded ${entry.value}, ` +
        `actual ${actualHeaderHash} (${archive})`
    );
  }

  const snapshot = await inspect(archive);
  if (snapshot.stat.size < snapshot.expectedSize) {
    throw new Error(
      `app.asar is incomplete: ${snapshot.stat.size} bytes, expected at least ` +
        `${snapshot.expectedSize} (${archive})`
    );
  }
  const contents = await verifyContents(archive, snapshot);
  if (!contents.ok) {
    throw new Error(
      `app.asar has ${contents.mismatches.length} corrupt packed file(s): ` +
        contents.mismatches
          .map(
            (mismatch) =>
              `${mismatch.path} expected ${mismatch.expected}, got ${mismatch.actual}`
          )
          .join("; ")
    );
  }
  return { archive, files: contents.checked, bytes: snapshot.stat.size };
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });

const waitForExit = async (child, timeoutMs) => {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    delay(timeoutMs).then(() => false),
  ]);
};

const launchCheck = async (executable) => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "gnf-build-launch-"));
  const port = await freePort();
  const child = spawn(
    executable,
    [
      `--remote-debugging-port=${port}`,
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
    ],
    {
      env: {
        ...process.env,
        GNF_PORTABLE_NO_IMPORT: "1",
        MI_PROFILE_DIR: profile,
        MI_PROFILE_MODE: "separate",
        ELECTRON_ENABLE_LOGGING: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));
  let target = null;
  const deadline = Date.now() + 60_000;

  try {
    while (Date.now() < deadline) {
      if (/ASAR Integrity Violation/i.test(output)) {
        throw new Error(
          `Packaged executable hit an ASAR violation:\n${tail(output)}`
        );
      }
      if (child.exitCode !== null) {
        throw new Error(
          `Packaged executable exited before opening a page (code ` +
            `${child.exitCode}):\n${tail(output)}`
        );
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        const targets = await response.json();
        target = targets.find(
          (entry) => entry.type === "page" && entry.webSocketDebuggerUrl
        );
        if (target) break;
      } catch {
        /* devtools endpoint is not ready yet */
      }
      await delay(500);
    }
    if (!target) {
      throw new Error(
        `Packaged executable opened no renderer within 60s:\n${tail(output)}`
      );
    }
    // Let the main process finish its first render and catch an immediate
    // ASAR validation failure before declaring the package launchable.
    await delay(3_000);
    if (/ASAR Integrity Violation/i.test(output)) {
      throw new Error(
        `Packaged executable hit an ASAR violation:\n${tail(output)}`
      );
    }
    if (child.exitCode !== null) {
      throw new Error(
        `Packaged executable exited after opening a page (code ` +
          `${child.exitCode}):\n${tail(output)}`
      );
    }
    return { port, target: target.url };
  } finally {
    child.kill();
    if (!(await waitForExit(child, 5_000))) {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
      await waitForExit(child, 5_000);
    }
    await fs.rm(profile, { recursive: true, force: true }).catch(() => {});
  }
};

const main = async () => {
  if (process.platform !== "win32") {
    console.log("Packaged launch assertion skipped: not a Windows host.");
    return;
  }
  const outputFlag = process.argv.indexOf("--output");
  const outputDir = path.resolve(
    outputFlag >= 0 && process.argv[outputFlag + 1]
      ? process.argv[outputFlag + 1]
      : (process.env.GNF_BUILD_OUTPUT ?? "dist")
  );
  const executable = await locate(outputDir);
  const archive = await staticCheck(executable);
  const launched = await launchCheck(executable);
  console.log(
    `Packaged launch assertion passed: ${executable} launched with a ` +
      `disposable profile (${archive.files} packed files, ${archive.bytes} bytes; ` +
      `renderer ${launched.target}).`
  );
};

main().catch((error) => {
  console.error(`Packaged launch assertion FAILED:\n${error.stack ?? error}`);
  process.exitCode = 1;
});
