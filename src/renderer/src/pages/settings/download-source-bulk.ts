import type { DownloadSource } from "@types";

/**
 * Parsing and bounded import for the bulk download-source list. The main process
 * still validates and registers each URL; this module only decides what to ask it
 * for, in what order, and how to report every line back to the user.
 */

export const BULK_SOURCE_LIMIT = 500;
export const BULK_SOURCE_CONCURRENCY = 3;

export type BulkSourceProblem =
  | "duplicate"
  | "already-exists"
  | "invalid-url"
  | "unsupported-protocol";

export interface BulkSourceEntry {
  /** 1-based line number in the pasted list, so a report points at the text. */
  line: number;
  value: string;
  /** Absent when the line is not a usable HTTP(S) URL. */
  url: string | null;
  problem: BulkSourceProblem | null;
}

export interface BulkSourceParseResult {
  entries: BulkSourceEntry[];
  /** Entries with no problem, in list order, ready to import. */
  actionable: BulkSourceEntry[];
  /** More usable lines were listed than the import cap allows. */
  truncated: boolean;
}

export type BulkSourceImportStatus = "added" | "already-exists" | "failed";

export interface BulkSourceImportResult {
  line: number;
  url: string;
  status: BulkSourceImportStatus;
  message: string | null;
}

export interface BulkSourceCounts {
  ready: number;
  duplicate: number;
  alreadyExists: number;
  invalid: number;
}

/** One pass for the summary instead of four filters in the view. */
export const countBulkSourceEntries = (
  entries: readonly BulkSourceEntry[]
): BulkSourceCounts => {
  const counts: BulkSourceCounts = {
    ready: 0,
    duplicate: 0,
    alreadyExists: 0,
    invalid: 0,
  };

  for (const entry of entries) {
    switch (entry.problem) {
      case null:
        counts.ready += 1;
        break;
      case "duplicate":
        counts.duplicate += 1;
        break;
      case "already-exists":
        counts.alreadyExists += 1;
        break;
      case "invalid-url":
      case "unsupported-protocol":
        counts.invalid += 1;
        break;
    }
  }

  return counts;
};

/**
 * Skipped rows that still explain the list. Once a line has an import result it
 * is not "skipped": after the source list refreshes, a line the user just added
 * would otherwise reappear as "already present".
 */
export const listSkippedBulkSources = (
  entries: readonly BulkSourceEntry[],
  results: readonly BulkSourceImportResult[]
): BulkSourceEntry[] => {
  const imported = new Set(results.map((result) => result.line));

  return entries.filter(
    (entry) => entry.problem !== null && !imported.has(entry.line)
  );
};

/**
 * A retry replaces the row for its line; results are never appended twice, so a
 * successful retry clears the failure instead of leaving a stale row behind.
 */
export const mergeBulkImportResults = (
  current: readonly BulkSourceImportResult[],
  next: readonly BulkSourceImportResult[]
): BulkSourceImportResult[] => {
  const byLine = new Map<number, BulkSourceImportResult>();

  for (const result of [...current, ...next]) {
    byLine.set(result.line, result);
  }

  return [...byLine.values()].sort((left, right) => left.line - right.line);
};

const isComment = (value: string) =>
  value.startsWith("#") || value.startsWith("//");

const describeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message
    .replace(/^Error invoking remote method '[^']+':\s*/i, "")
    .replace(/^Error:\s*/i, "")
    .trim();
};

/**
 * Parse a TXT list: one source URL per line, blanks and `#`/`//` comments
 * ignored. Each remaining line is reported once, even when it is not usable, so
 * the user can see exactly which line was skipped and why.
 */
export const parseBulkDownloadSources = (
  text: string,
  existingUrls: readonly string[] = []
): BulkSourceParseResult => {
  const existing = new Set(existingUrls.map((url) => url.trim()));
  const seen = new Set<string>();
  const entries: BulkSourceEntry[] = [];
  let usable = 0;
  let truncated = false;

  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const value = raw.trim();

    if (!value || isComment(value)) continue;

    let problem: BulkSourceProblem | null = null;
    let url: string | null = value;

    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        problem = "unsupported-protocol";
        url = null;
      }
    } catch {
      problem = "invalid-url";
      url = null;
    }

    if (url && seen.has(url)) problem = "duplicate";
    else if (url && existing.has(url)) problem = "already-exists";

    if (url) seen.add(url);
    if (!problem) usable += 1;

    if (usable > BULK_SOURCE_LIMIT) {
      truncated = true;
      break;
    }

    entries.push({ line: index + 1, value, url, problem });
  }

  return {
    entries,
    actionable: entries.filter((entry) => entry.problem === null),
    truncated,
  };
};

/**
 * Import the actionable entries three at a time. A failure never aborts the
 * list: every line gets a result in its original order, and `already exists`
 * means the source is present rather than missing.
 */
export const runBulkDownloadSourceImport = async (
  entries: readonly BulkSourceEntry[],
  addSource: (url: string) => Promise<unknown>,
  concurrency = BULK_SOURCE_CONCURRENCY
): Promise<BulkSourceImportResult[]> => {
  const queue = entries.filter(
    (entry): entry is BulkSourceEntry & { url: string } =>
      entry.problem === null && entry.url !== null
  );
  const results: BulkSourceImportResult[] = [];
  const workers = Math.max(1, Math.min(concurrency, queue.length));
  let next = 0;

  const work = async () => {
    while (next < queue.length) {
      const entry = queue[next++];

      try {
        await addSource(entry.url);
        results.push({
          line: entry.line,
          url: entry.url,
          status: "added",
          message: null,
        });
      } catch (error) {
        const message = describeError(error);
        results.push({
          line: entry.line,
          url: entry.url,
          status: /already exists/i.test(message) ? "already-exists" : "failed",
          message: message || null,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: workers }, work));

  return results.sort((left, right) => left.line - right.line);
};

/**
 * Export the current list as a TXT file that this importer can read back:
 * comments are ignored on import and the remaining lines are plain URLs.
 */
export const exportDownloadSourcesAsText = (
  sources: readonly Pick<DownloadSource, "url">[],
  exportedAt = new Date()
): string => {
  const urls = [...new Set(sources.map((source) => source.url.trim()))].filter(
    Boolean
  );

  return [
    "# GNF Launcher download sources",
    `# exported ${exportedAt.toISOString()}`,
    "# blank lines and # comments are ignored on import",
    ...urls,
    "",
  ].join("\n");
};
