import assert from "node:assert/strict";
import test from "node:test";

import {
  BULK_SOURCE_LIMIT,
  countBulkSourceEntries,
  exportDownloadSourcesAsText,
  listSkippedBulkSources,
  mergeBulkImportResults,
  parseBulkDownloadSources,
  runBulkDownloadSourceImport,
} from "./download-source-bulk.js";

const urlsOf = (result: ReturnType<typeof parseBulkDownloadSources>) =>
  result.entries.map((entry) => [entry.line, entry.url, entry.problem]);

test("parses one URL per line and ignores blanks and comments", () => {
  const result = parseBulkDownloadSources(
    [
      "# GNF list",
      "",
      "  https://example.org/a.json  ",
      "// second comment",
      "https://example.org/b.json",
      "   ",
    ].join("\r\n")
  );

  assert.equal(result.truncated, false);
  assert.deepEqual(urlsOf(result), [
    [3, "https://example.org/a.json", null],
    [5, "https://example.org/b.json", null],
  ]);
  assert.deepEqual(
    result.actionable.map((entry) => entry.url),
    ["https://example.org/a.json", "https://example.org/b.json"]
  );
});

test("reports duplicates, existing sources and invalid lines in place", () => {
  const result = parseBulkDownloadSources(
    [
      "https://example.org/a.json",
      "https://example.org/a.json",
      "https://example.org/known.json",
      "not a url",
      "ftp://example.org/a.json",
    ].join("\n"),
    ["https://example.org/known.json"]
  );

  assert.deepEqual(urlsOf(result), [
    [1, "https://example.org/a.json", null],
    [2, "https://example.org/a.json", "duplicate"],
    [3, "https://example.org/known.json", "already-exists"],
    [4, null, "invalid-url"],
    [5, null, "unsupported-protocol"],
  ]);
  assert.equal(result.actionable.length, 1);
});

test("caps usable lines instead of an unbounded import", () => {
  const lines = Array.from(
    { length: BULK_SOURCE_LIMIT + 5 },
    (_, index) => `https://example.org/${index}.json`
  );
  const result = parseBulkDownloadSources(lines.join("\n"));

  assert.equal(result.actionable.length, BULK_SOURCE_LIMIT);
  assert.equal(result.entries.length, BULK_SOURCE_LIMIT);
  assert.equal(result.truncated, true);
});

test("imports with bounded concurrency and keeps the list order", async () => {
  const result = parseBulkDownloadSources(
    Array.from(
      { length: 7 },
      (_, index) => `https://example.org/${index}.json`
    ).join("\n")
  );

  let inFlight = 0;
  let peak = 0;

  const imported = await runBulkDownloadSourceImport(
    result.entries,
    async (url) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      assert.match(url, /^https:\/\/example\.org\/\d+\.json$/);
    }
  );

  assert.equal(peak, 3);
  assert.deepEqual(
    imported.map((entry) => [entry.line, entry.status]),
    [
      [1, "added"],
      [2, "added"],
      [3, "added"],
      [4, "added"],
      [5, "added"],
      [6, "added"],
      [7, "added"],
    ]
  );
});

test("treats an already present source and a failure as reported rows", async () => {
  const result = parseBulkDownloadSources(
    [
      "https://example.org/added.json",
      "https://example.org/present.json",
      "https://example.org/broken.json",
    ].join("\n")
  );

  const imported = await runBulkDownloadSourceImport(
    result.entries,
    async (url) => {
      if (url.endsWith("present.json")) {
        throw new Error(
          "Error invoking remote method 'addDownloadSource': Error: Download source with this URL already exists"
        );
      }
      if (url.endsWith("broken.json")) {
        throw new Error("The source service timed out.");
      }
    }
  );

  assert.deepEqual(imported, [
    {
      line: 1,
      url: "https://example.org/added.json",
      status: "added",
      message: null,
    },
    {
      line: 2,
      url: "https://example.org/present.json",
      status: "already-exists",
      message: "Download source with this URL already exists",
    },
    {
      line: 3,
      url: "https://example.org/broken.json",
      status: "failed",
      message: "The source service timed out.",
    },
  ]);
});

test("counts each outcome once for the summary", () => {
  const parsed = parseBulkDownloadSources(
    [
      "https://example.org/a.json",
      "https://example.org/a.json",
      "https://example.org/known.json",
      "not a url",
      "ftp://example.org/a.json",
    ].join("\n"),
    ["https://example.org/known.json"]
  );

  assert.deepEqual(countBulkSourceEntries(parsed.entries), {
    ready: 1,
    duplicate: 1,
    alreadyExists: 1,
    invalid: 2,
  });
});

test("a retry replaces the failed row instead of appending it", () => {
  const initial = mergeBulkImportResults(
    [],
    [
      {
        line: 1,
        url: "https://example.org/a.json",
        status: "added",
        message: null,
      },
      {
        line: 2,
        url: "https://example.org/b.json",
        status: "failed",
        message: "The source service timed out.",
      },
    ]
  );

  const retried = mergeBulkImportResults(initial, [
    {
      line: 2,
      url: "https://example.org/b.json",
      status: "added",
      message: null,
    },
  ]);

  assert.deepEqual(retried, [
    {
      line: 1,
      url: "https://example.org/a.json",
      status: "added",
      message: null,
    },
    {
      line: 2,
      url: "https://example.org/b.json",
      status: "added",
      message: null,
    },
  ]);
  assert.equal(
    retried.filter((result) => result.status === "failed").length,
    0
  );
});

test("hides a skipped row once that line has an import result", () => {
  const parsed = parseBulkDownloadSources(
    ["https://example.org/new.json", "https://example.org/known.json"].join(
      "\n"
    ),
    ["https://example.org/known.json"]
  );

  assert.equal(listSkippedBulkSources(parsed.entries, []).length, 1);

  const afterRefresh = listSkippedBulkSources(parsed.entries, [
    {
      line: 1,
      url: "https://example.org/new.json",
      status: "added",
      message: null,
    },
  ]);

  assert.deepEqual(
    afterRefresh.map((entry) => [entry.line, entry.problem]),
    [[2, "already-exists"]]
  );
});

test("exports a list that imports back to the same sources", () => {
  const text = exportDownloadSourcesAsText([
    { url: "https://example.org/b.json" },
    { url: "https://example.org/a.json" },
    { url: "https://example.org/a.json" },
  ]);

  assert.match(text, /^# GNF Launcher download sources\n/);

  const reparsed = parseBulkDownloadSources(text);
  assert.deepEqual(
    reparsed.actionable.map((entry) => entry.url),
    ["https://example.org/b.json", "https://example.org/a.json"]
  );
});
