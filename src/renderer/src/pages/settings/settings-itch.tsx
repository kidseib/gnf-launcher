import { useEffect, useState } from "react";
import { Button, TextField } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import { ITCH_PLUGIN_ID } from "@shared";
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
  const [pluginActive, setPluginActive] = useState(false);

  useEffect(() => {
    void window.electron
      .hasStoredItchApiKey()
      .then(setHasStoredKey)
      .catch(() => setHasStoredKey(false));
    void window.electron
      .getPlugins()
      .then((plugins) =>
        setPluginActive(
          plugins.some(
            (plugin) => plugin.manifest.id === ITCH_PLUGIN_ID && plugin.enabled
          )
        )
      )
      .catch(() => setPluginActive(false));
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
    await window.electron.clearStoredItchApiKey();
    setHasStoredKey(false);
    setStatus("Saved itch.io API key removed.");
  };

  return (
    <section>
      <h3>itch.io</h3>
      <p>
        Paste an itch.io API key once. Hydra finds an existing Butler or
        installs the official stable build automatically, imports your owned
        games and detects installed copies. You do not need to download Butler
        or locate its executable yourself.
      </p>
      <p>
        Create a key on itch.io under <strong>Settings → API keys</strong>. It
        is used only for the import you start here. You do not need to create an
        itch.io app password or install anything by hand.
      </p>
      {pluginActive && (
        <p role="status">
          <strong>Built-in itch provider active.</strong> Imports run through
          the plugin at <strong>Settings → Plugins</strong>, where you can
          disable it or roll back to Hydra&apos;s native provider. Your library,
          favourites, collections, artwork, hidden games and playtime are kept.
        </p>
      )}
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
    </section>
  );
}
