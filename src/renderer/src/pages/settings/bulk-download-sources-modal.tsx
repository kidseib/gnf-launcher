import { useEffect, useMemo, useRef, useState } from "react";

import { Button, Modal } from "@renderer/components";
import { logger } from "@renderer/logger";
import { DownloadIcon, PlusIcon, SyncIcon } from "@primer/octicons-react";
import type { DownloadSource } from "@types";

import {
  BULK_SOURCE_CONCURRENCY,
  exportDownloadSourcesAsText,
  parseBulkDownloadSources,
  runBulkDownloadSourceImport,
  type BulkSourceEntry,
  type BulkSourceImportResult,
  type BulkSourceImportStatus,
} from "./download-source-bulk";
import "./bulk-download-sources-modal.scss";

interface BulkDownloadSourcesModalProps {
  visible: boolean;
  onClose: () => void;
  sources: readonly Pick<DownloadSource, "url">[];
  onImported: () => void;
}

const statusLabel = (status: BulkSourceImportStatus) => {
  switch (status) {
    case "added":
      return "Added";
    case "already-exists":
      return "Already present";
    case "failed":
      return "Failed";
  }
};

export function BulkDownloadSourcesModal({
  visible,
  onClose,
  sources,
  onImported,
}: Readonly<BulkDownloadSourcesModalProps>) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [results, setResults] = useState<BulkSourceImportResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const existingUrls = useMemo(
    () => sources.map((source) => source.url),
    [sources]
  );
  const parsed = useMemo(
    () => parseBulkDownloadSources(text, existingUrls),
    [text, existingUrls]
  );

  const failed = results.filter((result) => result.status === "failed");

  useEffect(() => {
    if (visible) return;

    setText("");
    setFileName("");
    setResults([]);
    setError("");
    setBusy(false);
  }, [visible]);

  const importEntries = async (entries: readonly BulkSourceEntry[]) => {
    if (!entries.length) return;

    setBusy(true);
    setError("");

    try {
      const imported = await runBulkDownloadSourceImport(
        entries,
        (url) => window.electron.addDownloadSource(url),
        BULK_SOURCE_CONCURRENCY
      );
      setResults((current) =>
        [...current, ...imported].sort((a, b) => a.line - b.line)
      );
      onImported();
    } catch (importError) {
      logger.error("Failed to import download source list:", importError);
      setError(
        importError instanceof Error ? importError.message : String(importError)
      );
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File) => {
    try {
      const content = await file.text();
      setText(content);
      setFileName(file.name);
      setResults([]);
      setError("");
    } catch (readError) {
      setError(
        readError instanceof Error ? readError.message : String(readError)
      );
    }
  };

  const exportList = () => {
    const text = exportDownloadSourcesAsText(sources);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = "gnf-download-sources.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const failedEntries = parsed.entries.filter((entry) =>
    failed.some((result) => result.line === entry.line)
  );

  return (
    <Modal
      visible={visible}
      title="Import download sources"
      description="Paste one JSON source URL per line or load a TXT file. Blank lines and # comments are ignored; duplicates are skipped."
      onClose={busy ? () => {} : onClose}
      clickOutsideToClose={!busy}
    >
      <div className="bulk-download-sources">
        <div className="bulk-download-sources__file-row">
          <Button
            type="button"
            theme="outline"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            <DownloadIcon />
            Load TXT file
          </Button>
          <input
            ref={fileInput}
            className="bulk-download-sources__file-input"
            type="file"
            accept=".txt,text/plain"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readFile(file);
              event.target.value = "";
            }}
          />
          {fileName && (
            <small className="bulk-download-sources__file-name">
              {fileName}
            </small>
          )}
          <Button
            type="button"
            theme="outline"
            disabled={!sources.length}
            onClick={exportList}
          >
            <DownloadIcon />
            Export TXT
          </Button>
        </div>

        <textarea
          className="bulk-download-sources__textarea"
          aria-label="Download source URLs"
          placeholder={
            "https://example.org/source.json\n# comments are ignored"
          }
          spellCheck={false}
          value={text}
          disabled={busy}
          onChange={(event) => {
            setText(event.target.value);
            setResults([]);
            setError("");
          }}
        />

        <div className="bulk-download-sources__summary" role="status">
          <span>{parsed.actionable.length} ready</span>
          <span>
            {
              parsed.entries.filter((entry) => entry.problem === "duplicate")
                .length
            }{" "}
            duplicate
          </span>
          <span>
            {
              parsed.entries.filter(
                (entry) => entry.problem === "already-exists"
              ).length
            }{" "}
            already present
          </span>
          <span>
            {
              parsed.entries.filter(
                (entry) =>
                  entry.problem === "invalid-url" ||
                  entry.problem === "unsupported-protocol"
              ).length
            }{" "}
            invalid
          </span>
          {parsed.truncated && (
            <span className="bulk-download-sources__warning">
              Only the first usable lines are imported.
            </span>
          )}
        </div>

        {parsed.entries.some((entry) => entry.problem) && (
          <ul className="bulk-download-sources__skipped">
            {parsed.entries
              .filter((entry) => entry.problem)
              .slice(0, 50)
              .map((entry) => (
                <li key={`${entry.line}-${entry.problem}`}>
                  <span className="bulk-download-sources__line">
                    Line {entry.line}
                  </span>
                  <span className="bulk-download-sources__skipped-value">
                    {entry.value}
                  </span>
                  <span className="bulk-download-sources__skipped-reason">
                    {entry.problem === "already-exists"
                      ? "already in the list"
                      : entry.problem === "unsupported-protocol"
                        ? "only http and https are supported"
                        : entry.problem === "invalid-url"
                          ? "not a valid URL"
                          : "duplicate of an earlier line"}
                  </span>
                </li>
              ))}
          </ul>
        )}

        {results.length > 0 && (
          <ul className="bulk-download-sources__results">
            {results.map((result) => (
              <li
                key={`${result.line}-${result.url}`}
                className={`bulk-download-sources__result bulk-download-sources__result--${result.status}`}
              >
                <span className="bulk-download-sources__line">
                  Line {result.line}
                </span>
                <span className="bulk-download-sources__result-url">
                  {result.url}
                </span>
                <span>{statusLabel(result.status)}</span>
                {result.message && (
                  <small className="bulk-download-sources__message">
                    {result.message}
                  </small>
                )}
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p className="bulk-download-sources__error" role="alert">
            {error}
          </p>
        )}

        <div className="bulk-download-sources__actions">
          <Button
            type="button"
            theme="outline"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </Button>
          {failedEntries.length > 0 && (
            <Button
              type="button"
              theme="outline"
              disabled={busy}
              onClick={() => void importEntries(failedEntries)}
            >
              <SyncIcon />
              Retry {failedEntries.length} failed
            </Button>
          )}
          <Button
            type="button"
            disabled={busy || parsed.actionable.length === 0}
            onClick={() => void importEntries(parsed.actionable)}
          >
            {busy ? <SyncIcon /> : <PlusIcon />}
            {busy
              ? "Importing…"
              : `Import ${parsed.actionable.length} source${parsed.actionable.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
