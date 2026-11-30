import { useEffect, useState } from "react";
import { Button, TextField } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import type { ItchImportProgress } from "@types";

const describeProgress = (progress: ItchImportProgress): string => {
  switch (progress.phase) {
    case "authenticating":
      return "Signing in to itch.io...";
    case "enumerating":
      return `Reading your library: ${progress.processed} games found`;
    case "resolving-installs":
      return progress.total
        ? `Checking installs and updates: ${progress.processed}/${progress.total}`
        : "Checking installs and updates...";
    case "finalizing":
      return "Saving your library...";
  }
};

export function SettingsItch() {
  const { updateLibrary } = useLibrary();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<ItchImportProgress | null>(null);

  useEffect(() => {
    if (!busy) return;

    return window.electron.onItchImportProgress(setProgress);
  }, [busy]);

  const importLibrary = async () => {
    setBusy(true);
    setStatus("");
    setProgress(null);
    const apiKey = key;
    setKey("");

    try {
      const result = await window.electron.importItchLibrary(apiKey);

      if (result) {
        await updateLibrary();
        setStatus(
          `Added ${result.added}, updated ${result.updated} of ${result.owned} owned itch.io games (${result.installed} installed).`
        );
      } else {
        setStatus("Import cancelled.");
      }
    } catch {
      setStatus(
        "Import failed. Check the itch.io key, the Butler executable, and your connection."
      );
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const cancelImport = () => {
    void window.electron.cancelItchImport();
  };

  return (
    <section>
      <h3>itch.io</h3>
      <p>
        Import your owned games with an itch.io API key and the official Butler
        executable. Installed games launch from your library and track playtime;
        everything else opens the itch.io app.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void importLibrary();
        }}
      >
        <TextField
          label="itch.io API key"
          type="password"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          disabled={busy}
          autoComplete="off"
        />
        <Button type="submit" disabled={!key.trim() || busy}>
          {busy ? "Importing..." : "Import itch.io library"}
        </Button>
        {busy && (
          <Button type="button" onClick={cancelImport}>
            Cancel
          </Button>
        )}
      </form>
      {busy && progress && <p role="status">{describeProgress(progress)}</p>}
      {!busy && status && <p role="status">{status}</p>}
    </section>
  );
}
