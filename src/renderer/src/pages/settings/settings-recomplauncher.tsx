import { useEffect, useState } from "react";
import { RocketIcon } from "@primer/octicons-react";
import { Button } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import type { RecompLauncherLibraryStatus } from "@types";
import { SettingsIntegrationCard } from "./settings-integration-card";

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("recomplauncher/library-not-found")) {
    return "RecompLauncher's library was not found. Open RecompLauncher once, then retry.";
  }
  if (message.includes("recomplauncher/no-launchable-games")) {
    return "No installed RecompLauncher game has a working executable. Launch one from RecompLauncher once, then retry.";
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

export function SettingsRecompLauncher() {
  const { updateLibrary } = useLibrary();
  const [status, setStatus] = useState<RecompLauncherLibraryStatus | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = async () => {
    try {
      setStatus(await window.electron.getRecompLauncherLibraryStatus());
    } catch {
      setStatus({ found: false, path: null, gameCount: 0 });
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const chooseFolder = async () => {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      setStatus(await window.electron.selectRecompLauncherLibraryPath());
      setMessage("Saved this RecompLauncher data folder.");
    } catch (chooseError) {
      setError(describeError(chooseError));
    } finally {
      setBusy(false);
    }
  };

  const clearFolder = async () => {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      setStatus(await window.electron.clearRecompLauncherLibraryPath());
      setMessage("Using automatic RecompLauncher detection again.");
    } catch (clearError) {
      setError(describeError(clearError));
    } finally {
      setBusy(false);
    }
  };

  const importGames = async () => {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await window.electron.importRecompLauncherLibrary();
      await updateLibrary();
      await refresh();
      setMessage(
        `Imported ${result.total} game${result.total === 1 ? "" : "s"}: ${result.added} new, ${result.updated} updated${
          result.skipped > 0
            ? `, ${result.skipped} without a working executable skipped`
            : ""
        }.`
      );
    } catch (importError) {
      setError(describeError(importError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsIntegrationCard
      title="RecompLauncher"
      logo={<RocketIcon size={24} />}
      status={
        status?.found
          ? `${status.gameCount} launchable game${status.gameCount === 1 ? "" : "s"}`
          : "Not detected"
      }
      statusTone={status?.found ? "success" : "neutral"}
      actions={
        <>
          <Button type="button" onClick={() => void refresh()} disabled={busy}>
            Refresh
          </Button>
          <Button
            type="button"
            onClick={() => void chooseFolder()}
            disabled={busy}
          >
            Choose data folder
          </Button>
          {status?.selectedPath && (
            <Button
              type="button"
              onClick={() => void clearFolder()}
              disabled={busy}
            >
              Use automatic detection
            </Button>
          )}
          <Button
            type="button"
            onClick={() => void importGames()}
            disabled={busy || !status?.found}
          >
            {busy ? "Importing…" : "Import installed games"}
          </Button>
        </>
      }
    >
      <p>
        Import the games already installed by RecompLauncher into your Hydra
        library. Hydra launches their existing executables directly, so
        favourites, collections, artwork and playtime stay with the game.
      </p>
      {!status?.found && (
        <small>
          Portable build or custom data folder? Choose the folder that contains
          library.json, or set RECOMPLAUNCHER_LIBRARY_PATH, then refresh.
        </small>
      )}
      {status?.selectedPath && (
        <small>
          Custom data folder selected. Detection is checked again on every
          refresh, so a moved folder is reported instead of trusted forever.
        </small>
      )}
      {status?.found && status.path && (
        <small title={status.path}>Library found at {status.path}</small>
      )}
      {status?.found && status.gameCount === 0 && (
        <small>
          RecompLauncher is installed, but no game has a launchable executable
          yet. Launch a game from RecompLauncher once, then refresh this page.
        </small>
      )}
      {message && <small>{message}</small>}
      {error && <small>{error}</small>}
    </SettingsIntegrationCard>
  );
}
