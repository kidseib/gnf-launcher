import assert from "node:assert/strict";
import test from "node:test";

import {
  API_URL,
  LARGE_FILE_BYTES,
  SCAN_END,
  SCAN_START,
  buildReportUrl,
  formatSize,
  mergeScanBlock,
  needsUploadUrlPath,
  renderScanBlock,
  resolveUploadTarget,
} from "./virustotal-scan.mjs";

const sha = "a".repeat(64);
const result = (name, flagged, total) => ({
  name,
  flagged,
  total,
  reportUrl: buildReportUrl(sha),
});

test("files over 32 MB use the upload URL path", () => {
  assert.equal(needsUploadUrlPath(LARGE_FILE_BYTES - 1), false);
  assert.equal(needsUploadUrlPath(LARGE_FILE_BYTES), false);
  assert.equal(needsUploadUrlPath(LARGE_FILE_BYTES + 1), true);
  assert.equal(needsUploadUrlPath(300 * 1024 * 1024), true);

  assert.equal(
    resolveUploadTarget(10 * 1024 * 1024, "https://upload.example/id"),
    `${API_URL}/files`
  );
  assert.equal(
    resolveUploadTarget(250 * 1024 * 1024, "https://upload.example/id"),
    "https://upload.example/id"
  );
});

test("size and report URL output are readable", () => {
  assert.equal(formatSize(241065280), "229.9 MB");
  assert.equal(
    buildReportUrl(sha),
    `https://www.virustotal.com/gui/file/${sha}`
  );
});

test("the Markdown writer prints one sorted row per file", () => {
  const block = renderScanBlock([
    result("portable.exe", 0, 72),
    result("installer.exe", 2, 70),
  ]);

  assert.ok(block.startsWith(SCAN_START));
  assert.ok(block.endsWith(SCAN_END));

  const rows = block.split("\n").filter((line) => line.startsWith("- `"));
  assert.equal(rows.length, 2);
  assert.match(
    rows[0],
    /^- `installer\.exe` — 2 \/ 70 engines — \[VirusTotal report\]\(https:\/\//
  );
  assert.match(rows[1], /^- `portable\.exe` — 0 \/ 72 engines —/);
  assert.match(block, /unsigned/);
  assert.match(block, /checksum is the stronger check/);
});

test("a second platform is merged into the existing scan block", () => {
  const first = renderScanBlock([
    result("gnf-launcher_1.0.11_amd64.deb", 1, 70),
    result("gnf-launcher-1.0.11.x86_64.rpm", 0, 69),
  ]);
  const merged = mergeScanBlock(`GNF Launcher build.\n\n${first}\n`, [
    result("gnf-launcher-1.0.11-setup.exe", 3, 72),
  ]);

  assert.match(merged, /GNF Launcher build\./);
  assert.match(merged, /gnf-launcher_1\.0\.11_amd64\.deb/);
  assert.match(merged, /gnf-launcher-1\.0\.11\.x86_64\.rpm/);
  assert.match(merged, /gnf-launcher-1\.0\.11-setup\.exe/);
  assert.equal(merged.match(/<!-- virustotal:start -->/g).length, 1);

  const updated = mergeScanBlock(merged, [
    result("gnf-launcher_1.0.11_amd64.deb", 0, 70),
  ]);
  assert.equal(updated.match(/gnf-launcher_1\.0\.11_amd64\.deb/g).length, 1);
  assert.match(
    updated,
    /^- `gnf-launcher_1\.0\.11_amd64\.deb` — 0 \/ 70 engines —/m
  );
});

test("the scan block is appended when the notes have none", () => {
  const merged = mergeScanBlock("Only notes.", [
    result("gnf-launcher-1.0.11-setup.exe", 0, 72),
  ]);

  assert.ok(merged.startsWith("Only notes.\n\n"));
  assert.ok(merged.includes(SCAN_START));
  assert.ok(merged.includes(SCAN_END));
});
