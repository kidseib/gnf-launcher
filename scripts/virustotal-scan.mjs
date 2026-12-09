#!/usr/bin/env node
/**
 * Scan release files with VirusTotal and publish the result links.
 *
 * Usage:
 *   node scripts/virustotal-scan.mjs --dist dist --release-notes
 *   node scripts/virustotal-scan.mjs path/to/setup.exe path/to/app.AppImage
 *   VIRUSTOTAL_API_KEY=... node scripts/virustotal-scan.mjs --dist dist
 *
 * The key comes from the environment, never from a file in the repository, and
 * is never printed. With no key the script prints "skipped, no key" and exits
 * 0, so a release without the secret still succeeds.
 *
 * Limits of the free VirusTotal API: 4 requests per minute, files above 32 MB
 * need an upload URL first, and the API must not be used commercially. GNF is
 * free, so the free tier is allowed.
 *
 * Submitting a file adds it to the public VirusTotal dataset. That is intended
 * for these builds.
 *
 * The script writes a JSON file and a Markdown block, and with --release-notes
 * it merges one row per file into the GitHub release body.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  openAsBlob,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const API_URL = "https://www.virustotal.com/api/v3";
export const UPLOAD_URL_ENDPOINT = `${API_URL}/files/upload_url`;
export const REPORT_BASE_URL = "https://www.virustotal.com/gui/file";
export const LARGE_FILE_BYTES = 32 * 1024 * 1024;
export const MIN_REQUEST_INTERVAL_MS = 15_000;
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
export const SCAN_START = "<!-- virustotal:start -->";
export const SCAN_END = "<!-- virustotal:end -->";
export const SCAN_EXTENSIONS = [".exe", ".msi", ".appimage", ".deb", ".rpm"];

const SCAN_SENTENCE =
  "The Windows builds are unsigned, and a few engines may flag an unsigned installer. The checksum is the stronger check: compare the file with `SHA256SUMS-windows.txt` or `SHA256SUMS-linux.txt`.";

export const needsUploadUrlPath = (size) => size > LARGE_FILE_BYTES;

export const resolveUploadTarget = (size, uploadUrl) =>
  needsUploadUrlPath(size) ? uploadUrl : `${API_URL}/files`;

export const formatSize = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export const buildReportUrl = (sha256) => `${REPORT_BASE_URL}/${sha256}`;

const scanRow = (result) =>
  `- \`${result.name}\` — ${result.flagged} / ${result.total} engines — [VirusTotal report](${result.reportUrl})`;

const renderScanLines = (rows) => [
  SCAN_START,
  "",
  "## VirusTotal reports",
  "",
  "The scan is public; anyone with the link can open it.",
  "",
  ...[...rows.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, line]) => line),
  "",
  SCAN_SENTENCE,
  "",
  SCAN_END,
];

export const renderScanBlock = (results) =>
  renderScanLines(
    new Map(results.map((result) => [result.name, scanRow(result)]))
  ).join("\n");

/**
 * Merge the rows of one platform into an existing body. Rows for other files
 * are kept, so the two release workflows do not erase each other's results.
 */
export const mergeScanBlock = (body, results) => {
  const rows = new Map();
  const startIndex = body.indexOf(SCAN_START);
  const endIndex = body.indexOf(SCAN_END, startIndex);

  if (startIndex >= 0 && endIndex > startIndex) {
    for (const line of body
      .slice(startIndex + SCAN_START.length, endIndex)
      .split("\n")) {
      const match = line.match(/^- `([^`]+)`/);
      if (match) rows.set(match[1], line);
    }
  }

  for (const result of results) rows.set(result.name, scanRow(result));
  const block = renderScanLines(rows).join("\n");

  if (startIndex < 0 || endIndex < 0) {
    return `${body.trimEnd()}\n\n${block}\n`;
  }

  return `${body.slice(0, startIndex)}${block}${body.slice(endIndex + SCAN_END.length)}`;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class RateLimiter {
  constructor(minIntervalMs) {
    this.minIntervalMs = minIntervalMs;
    this.nextAt = 0;
  }

  async wait() {
    const now = Date.now();
    if (now < this.nextAt) await sleep(this.nextAt - now);
    this.nextAt = Date.now() + this.minIntervalMs;
  }
}

const hashFile = (filePath) =>
  new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(filePath)
      .on("error", reject)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")));
  });

const describeError = async (response) => {
  let detail = `HTTP ${response.status}`;
  try {
    const payload = await response.json();
    if (payload?.error?.code) detail += ` ${payload.error.code}`;
    if (payload?.error?.message) detail += `: ${payload.error.message}`;
  } catch {
    // The response body is not JSON; the status is enough.
  }
  return detail;
};

const callApi = async ({ limiter, apiKey, url, method = "GET", body }) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await limiter.wait();
    const response = await fetch(url, {
      method,
      headers: apiKey ? { "x-apikey": apiKey } : {},
      body,
    });
    if (response.status === 429 && attempt === 0) {
      console.log("VirusTotal rate limit hit; waiting 60 seconds.");
      await sleep(60_000);
      continue;
    }
    return response;
  }
  throw new Error("VirusTotal rate limit was hit twice. Try again later.");
};

const isFatal = (message) =>
  message.includes("HTTP 401") || message.includes("HTTP 403");

const pollAnalysis = async ({
  limiter,
  apiKey,
  analysisId,
  timeoutMs,
  name,
}) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const response = await callApi({
      limiter,
      apiKey,
      url: `${API_URL}/analyses/${analysisId}`,
    });
    if (!response.ok) {
      throw new Error(
        `Could not read the analysis for ${name}: ${await describeError(response)}`
      );
    }
    const payload = await response.json();
    const attributes = payload?.data?.attributes ?? {};
    if (attributes.status === "completed") return attributes.stats ?? {};
    if (Date.now() > deadline) {
      throw new Error(
        `VirusTotal did not finish the scan of ${name} within ${Math.round(
          timeoutMs / 1000
        )} seconds.`
      );
    }
  }
};

const uploadAndWait = async ({
  filePath,
  size,
  name,
  limiter,
  apiKey,
  timeoutMs,
}) => {
  let uploadUrl = `${API_URL}/files`;
  if (needsUploadUrlPath(size)) {
    const urlResponse = await callApi({
      limiter,
      apiKey,
      url: UPLOAD_URL_ENDPOINT,
    });
    if (!urlResponse.ok) {
      throw new Error(
        `Could not get an upload URL for ${name}: ${await describeError(urlResponse)}`
      );
    }
    const urlPayload = await urlResponse.json();
    if (typeof urlPayload?.data !== "string") {
      throw new Error("VirusTotal returned no upload URL.");
    }
    uploadUrl = resolveUploadTarget(size, urlPayload.data);
  }

  const form = new FormData();
  form.append("file", await openAsBlob(filePath), name);
  const uploadResponse = await callApi({
    limiter,
    apiKey,
    url: uploadUrl,
    method: "POST",
    body: form,
  });
  if (!uploadResponse.ok) {
    throw new Error(
      `Upload of ${name} failed: ${await describeError(uploadResponse)}`
    );
  }
  const uploadPayload = await uploadResponse.json();
  const analysisId = uploadPayload?.data?.id;
  if (!analysisId) {
    throw new Error(`VirusTotal returned no analysis id for ${name}.`);
  }
  return pollAnalysis({ limiter, apiKey, analysisId, timeoutMs, name });
};

const scanFile = async ({ filePath, limiter, apiKey, timeoutMs }) => {
  const name = path.basename(filePath);
  const size = statSync(filePath).size;
  const sha256 = await hashFile(filePath);

  console.log(`\n${name}`);
  console.log(`  size: ${formatSize(size)}`);
  console.log(`  sha256: ${sha256}`);

  const reportResponse = await callApi({
    limiter,
    apiKey,
    url: `${API_URL}/files/${sha256}`,
  });

  let stats;
  let source;
  if (reportResponse.ok) {
    const payload = await reportResponse.json();
    stats = payload?.data?.attributes?.last_analysis_stats ?? {};
    source = "existing report";
  } else if (reportResponse.status === 404) {
    console.log("  not known to VirusTotal; uploading");
    stats = await uploadAndWait({
      filePath,
      size,
      name,
      limiter,
      apiKey,
      timeoutMs,
    });
    source = "uploaded";
  } else {
    throw new Error(
      `Could not read the report for ${name}: ${await describeError(reportResponse)}`
    );
  }

  const flagged = stats.malicious ?? 0;
  const total = Object.values(stats).reduce(
    (sum, count) => sum + (typeof count === "number" ? count : 0),
    0
  );

  const result = {
    name,
    size,
    sha256,
    flagged,
    total,
    source,
    reportUrl: buildReportUrl(sha256),
  };

  console.log(`  engines that flagged it: ${flagged} / ${total}`);
  console.log(`  report: ${result.reportUrl}`);
  return result;
};

const listReleaseFiles = (distDir) => {
  if (!existsSync(distDir)) {
    throw new Error(`Folder ${distDir} does not exist.`);
  }
  return readdirSync(distDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) =>
      SCAN_EXTENSIONS.some((extension) =>
        name.toLowerCase().endsWith(extension)
      )
    )
    .map((name) => path.join(distDir, name))
    .sort();
};

const updateReleaseNotes = async ({ results, notesPath }) => {
  const tag = process.env.RELEASE_TAG;
  if (!tag || !process.env.GH_REPO) {
    console.log("Release notes skipped, no RELEASE_TAG or GH_REPO.");
    return;
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const view = spawnSync(
      "gh",
      ["release", "view", tag, "--json", "body", "--jq", ".body"],
      { encoding: "utf8" }
    );
    if (view.status !== 0) {
      throw new Error(`gh release view failed: ${view.stderr.trim()}`);
    }

    writeFileSync(
      notesPath,
      `${mergeScanBlock(view.stdout.trimEnd(), results)}\n`
    );
    const edit = spawnSync(
      "gh",
      ["release", "edit", tag, "--notes-file", notesPath],
      { encoding: "utf8" }
    );
    if (edit.status !== 0) {
      throw new Error(`gh release edit failed: ${edit.stderr.trim()}`);
    }

    const verify = spawnSync(
      "gh",
      ["release", "view", tag, "--json", "body", "--jq", ".body"],
      { encoding: "utf8" }
    );
    if (
      verify.status === 0 &&
      results.every((result) => verify.stdout.includes(result.name))
    ) {
      console.log(`Release notes updated for ${tag}.`);
      return;
    }
    await sleep(5000);
  }

  throw new Error("Could not add the results to the release notes.");
};

const parseOptions = (argv) => {
  const options = {
    dist: "dist",
    json: "virustotal-results.json",
    md: "virustotal-results.md",
    timeoutMs: DEFAULT_TIMEOUT_MS,
    releaseNotes: false,
    files: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dist") {
      options.dist = argv[++index];
    } else if (arg === "--json") {
      options.json = argv[++index];
    } else if (arg === "--md") {
      options.md = argv[++index];
    } else if (arg === "--timeout") {
      options.timeoutMs = Number(argv[++index]) * 1000;
    } else if (arg === "--release-notes") {
      options.releaseNotes = true;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option ${arg}.`);
    } else {
      options.files.push(arg);
    }
  }

  return options;
};

const main = async () => {
  const options = parseOptions(process.argv.slice(2));
  const apiKey = (process.env.VIRUSTOTAL_API_KEY ?? "").trim();

  if (!apiKey) {
    console.log("VirusTotal scan skipped, no key.");
    return 0;
  }

  const files = options.files.length
    ? options.files
    : listReleaseFiles(options.dist);
  if (!files.length) {
    throw new Error(`No release files found in ${options.dist}.`);
  }
  for (const file of files) {
    if (!existsSync(file)) throw new Error(`File ${file} does not exist.`);
  }

  const packageVersion = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8")
  ).version;
  const limiter = new RateLimiter(MIN_REQUEST_INTERVAL_MS);
  const results = [];
  const failures = [];

  for (const filePath of files) {
    try {
      results.push(
        await scanFile({
          filePath,
          limiter,
          apiKey,
          timeoutMs: options.timeoutMs,
        })
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(message);
      console.error(`  failed: ${message}`);
      if (isFatal(message)) break;
    }
  }

  if (results.length) {
    writeFileSync(
      options.json,
      `${JSON.stringify(
        {
          version: packageVersion,
          tag: `v${packageVersion}`,
          generatedAt: new Date().toISOString(),
          files: results,
        },
        null,
        2
      )}\n`
    );
    writeFileSync(options.md, `${renderScanBlock(results)}\n`);
    console.log(`\nWrote ${options.json} and ${options.md}.`);
  }

  if (options.releaseNotes && results.length) {
    await updateReleaseNotes({
      results,
      notesPath: "virustotal-notes.md",
    });
  }

  if (failures.length) {
    console.error(`\n${failures.length} file(s) could not be scanned.`);
    return 1;
  }
  return 0;
};

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
