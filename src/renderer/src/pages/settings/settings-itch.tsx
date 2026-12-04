import { useEffect, useState } from "react";
import { Button, TextField } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import { SettingsIntegrationCard } from "./settings-integration-card";
import { Gamepad2 } from "lucide-react";
import type { ItchImportProgress } from "@types";

const describeProgress = (progress: ItchImportProgress): string => {
  switch (progress.phase) {
    case "authenticating":
      return "Connecting to itch.io…";
    case "enumerating":
      return `Reading your library: ${progress.processed} games found`;
    case "resolving-installs":
      return progress.total
        ? `Checking installs and updates: ${progress.processed}/${progress.total}`
        : "Checking installs and updates…";
    case "finalizing":
      return "Saving your library…";
  }
};

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("itch/secure-storage-unavailable")) {
    return "The operating system credential store is unavailable. Uncheck “Remember” and import again.";
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

export function SettingsItch() {
  const { updateLibrary } = useLibrary();
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<ItchImportProgress | null>(null);

  useEffect(() => {
    void window.electron
      .hasStoredItchApiKey()
      .then(setHasStoredKey)
      .catch(() => setHasStoredKey(false));
  }, []);

  useEffect(() => {
    if (!busy) return;

    return window.electron.onItchImportProgress(setProgress);
  }, [busy]);

  const importLibrary = async () => {
    setBusy(true);
    setStatus("");
    setError("");
    setProgress(null);
    const apiKey = key;
    setKey("");

    try {
      const result = await window.electron.importItchLibrary(apiKey, remember);

      if (result) {
        await updateLibrary();
        if (remember && apiKey) setHasStoredKey(true);
        setStatus(
          `Added ${result.added} and updated ${result.updated} of ${result.owned} owned itch.io games (${result.installed} installed).` +
            (result.usedStoredKey
              ? " Used the key saved in your system credential store."
              : "")
        );
      } else {
        setStatus("Import cancelled.");
      }
    } catch (importError) {
      setError(describeError(importError));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const clearKey = async () => {
    setError("");
    try {
      await window.electron.clearStoredItchApiKey();
      setHasStoredKey(false);
      setStatus("Saved itch.io API key removed.");
    } catch (clearError) {
      setError(describeError(clearError));
    }
  };

  return (
    <SettingsIntegrationCard
      title="itch.io"
      logo={<Gamepad2 aria-hidden />}
      status={hasStoredKey ? "API key saved" : "API key required"}
      statusTone={hasStoredKey ? "success" : "neutral"}
    >
      <p>
        Import games you own and detect installed copies through the official
        itch.io Butler tool. Create a key under{" "}
        <strong>Settings → API keys</strong> on itch.io.
      </p>
      <Button
        type="button"
        onClick={() =>
          void window.electron.openExternal(
            "https://itch.io/user/settings/api-keys"
          )
        }
      >
        Open itch.io API keys
      </Button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void importLibrary();
        }}
      >
        <TextField
          label={
            hasStoredKey
              ? "itch.io API key (saved key will be used if left blank)"
              : "itch.io API key"
          }
          type="password"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          disabled={busy}
          autoComplete="off"
        />
        <label
          style={{
            display: "flex",
            gap: 8,
            alignItems: "flex-start",
            margin: "10px 0",
            fontSize: 13,
          }}
        >
          <input
            type="checkbox"
            checked={remember}
            disabled={busy}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span>
            Remember this key
            <small style={{ display: "block", opacity: 0.7 }}>
              Stored with the operating system credential vault, never in a
              plain-text file. Optional.
            </small>
          </span>
        </label>
        <Button type="submit" disabled={(!key.trim() && !hasStoredKey) || busy}>
          {busy ? "Importing…" : "Import itch.io library"}
        </Button>
        {busy && (
          <Button
            type="button"
            onClick={() => void window.electron.cancelItchImport()}
          >
            Cancel
          </Button>
        )}
        {hasStoredKey && !busy && (
          <Button type="button" onClick={() => void clearKey()}>
            Remove saved key
          </Button>
        )}
      </form>
      {busy && progress && <p role="status">{describeProgress(progress)}</p>}
      {!busy && status && <p role="status">{status}</p>}
      {error && (
        <p role="alert" style={{ color: "#ff9a9a" }}>
          {error}
        </p>
      )}
    </SettingsIntegrationCard>
  );
}
