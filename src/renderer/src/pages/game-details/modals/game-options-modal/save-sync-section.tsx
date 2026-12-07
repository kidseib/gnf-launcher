import { useCallback, useEffect, useState } from "react";
import {
  AlertIcon,
  CloudIcon,
  FileDirectoryIcon,
  HistoryIcon,
  SyncIcon,
  TrashIcon,
} from "@primer/octicons-react";
import { formatBytes } from "@shared";
import { useToast } from "@renderer/hooks";
import type { FreeSaveSyncOverview, GameShop } from "@types";
import "./save-sync-section.scss";

interface SaveSyncSectionProps {
  game: {
    shop: GameShop;
    objectId: string;
    title: string;
    freeSaveSyncEnabled?: boolean;
    freeSaveSyncPullBeforeLaunch?: boolean;
  };
}

const FOLDER_PROVIDER_LABEL: Record<string, string> = {
  "google-drive": "Google Drive",
  onedrive: "OneDrive",
  dropbox: "Dropbox",
  icloud: "iCloud Drive",
  syncthing: "Syncthing",
  rclone: "Rclone mount",
};

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("save-sync/folder-not-configured")) {
    return "Choose a synchronization folder first.";
  }
  if (message.includes("save-sync/game-running")) {
    return "Close the game before backing up or restoring saves.";
  }
  if (message.includes("save-sync/no-saves")) {
    return "No save files were found for this game. Play it once, then try again.";
  }
  if (message.includes("save-sync/folder-not-writable")) {
    return "That folder is not writable. Choose another folder or fix its permissions.";
  }
  if (message.includes("save-sync/snapshot-metadata-missing")) {
    return "This snapshot's metadata is missing or unreadable, so GNF will not delete it. It may belong to another PC.";
  }
  if (message.includes("save-sync/save-path-not-writable")) {
    return "That save file or folder is not writable. Choose another location or fix its permissions.";
  }
  if (message.includes("save-sync/invalid-save-path")) {
    return "That location is not a save file or folder.";
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

export function SaveSyncSection({ game }: SaveSyncSectionProps) {
  const { showSuccessToast, showErrorToast } = useToast();
  const [overview, setOverview] = useState<FreeSaveSyncOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await window.electron.getFreeSaveSyncOverview(
        game.shop,
        game.objectId
      );
      setOverview(next);
      setError(null);
    } catch (loadError) {
      setError(describeError(loadError));
    } finally {
      setIsLoading(false);
    }
  }, [game.objectId, game.shop]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (
    action: () => Promise<FreeSaveSyncOverview>,
    successMessage: string
  ) => {
    setIsBusy(true);
    setError(null);
    try {
      setOverview(await action());
      showSuccessToast(successMessage);
    } catch (actionError) {
      const message = describeError(actionError);
      setError(message);
      showErrorToast(message);
      // A failed snapshot is recorded in the main process. Refresh so the
      // persistent retry warning appears without reopening the panel.
      await window.electron
        .getFreeSaveSyncOverview(game.shop, game.objectId)
        .then(setOverview)
        .catch(() => {});
    } finally {
      setIsBusy(false);
      setPendingDelete(null);
      setPendingRestore(null);
    }
  };

  const chooseFolder = () =>
    run(
      () => window.electron.selectFreeSaveSyncFolder(game.shop, game.objectId),
      "Synchronization folder updated"
    );

  const openFolder = async () => {
    try {
      await window.electron.openFreeSaveSyncFolder(game.shop, game.objectId);
    } catch (actionError) {
      const message = describeError(actionError);
      setError(message);
      showErrorToast(message);
    }
  };

  const chooseSuggestedFolder = (suggestionId: string) =>
    run(
      () =>
        window.electron.selectFreeSaveSyncSuggestedFolder(
          game.shop,
          game.objectId,
          suggestionId
        ),
      "Synchronization folder updated"
    );

  const chooseSavePath = (kind: "file" | "folder") =>
    run(
      () =>
        window.electron.selectFreeSaveSyncSavePath(
          game.shop,
          game.objectId,
          kind
        ),
      kind === "file" ? "Save file selected" : "Save folder selected"
    );

  const clearSavePath = () =>
    run(
      () => window.electron.clearFreeSaveSyncSavePath(game.shop, game.objectId),
      "Using automatic save detection"
    );

  const backupNow = () =>
    run(
      () =>
        window.electron.createFreeSaveSyncBackup(
          game.shop,
          game.objectId,
          "Manual backup"
        ),
      "Save snapshot created"
    );

  const restore = (backupId: string) =>
    run(
      () =>
        window.electron.restoreFreeSaveSyncBackup(
          game.shop,
          game.objectId,
          backupId
        ),
      "Save snapshot restored. A safety backup was kept."
    );

  const remove = (backupId: string) =>
    run(
      () =>
        window.electron.deleteFreeSaveSyncBackup(
          game.shop,
          game.objectId,
          backupId
        ),
      "Save snapshot deleted"
    );

  const toggleEnabled = () =>
    run(
      () =>
        window.electron.setFreeSaveSyncEnabled(
          game.shop,
          game.objectId,
          !(overview?.enabled ?? false)
        ),
      overview?.enabled
        ? "Automatic save sync disabled"
        : "Automatic save sync enabled"
    );

  const togglePullBeforeLaunch = () =>
    run(
      () =>
        window.electron.setFreeSaveSyncPullBeforeLaunch(
          game.shop,
          game.objectId,
          !(overview?.pullBeforeLaunch ?? false)
        ),
      overview?.pullBeforeLaunch
        ? "Pre-launch pull disabled"
        : "Pre-launch pull enabled"
    );

  if (isLoading) {
    return <p className="save-sync__loading">Loading save synchronization…</p>;
  }

  return (
    <div className="save-sync">
      {overview && !overview.masterEnabled && (
        <p className="save-sync__warning">
          <AlertIcon size={12} />
          Save Sync is turned off for this PC. Local saves are untouched. Turn
          it on in Settings → Save sync, then come back here to back up or
          restore this game.
        </p>
      )}
      {overview?.legacyRetired && !overview?.pluginActive && (
        <p className="save-sync__warning">
          <AlertIcon size={12} />
          The GNF Sync plugin is not active. Automatic sync stays paused until
          you install and enable it.
        </p>
      )}
      <section className="save-sync__hero">
        <div>
          <span className="save-sync__eyebrow">
            <span className="save-sync__eyebrow-dot" />
            GNF Sync
          </span>
          <h3>Save synchronization</h3>
          <p>
            Free, account-optional snapshots of this game&apos;s saves. Use a
            folder already synced by Google Drive, OneDrive, Dropbox or
            Syncthing, or a mounted NAS/SMB/WebDAV share. GNF never replaces a
            save without a safety backup.
          </p>
        </div>
        <div className="save-sync__hero-actions">
          {overview?.folderConfigured && (
            <button
              type="button"
              className="save-sync__button save-sync__button--secondary"
              disabled={isBusy}
              onClick={() => void openFolder()}
            >
              <FileDirectoryIcon size={16} />
              Open folder
            </button>
          )}
          <button
            type="button"
            className="save-sync__button save-sync__button--secondary"
            disabled={isBusy}
            onClick={() => void chooseFolder()}
          >
            <FileDirectoryIcon size={16} />
            {overview?.folderConfigured ? "Change folder" : "Choose folder"}
          </button>
        </div>
      </section>

      {/* One line says who is responsible for this game's saves, so a
          paused or disabled engine is never mistaken for "nobody". */}
      <div className="save-sync__status-row" aria-label="Save manager">
        <span className="save-sync__status">
          <span className="save-sync__status-dot" />
          {!overview?.masterEnabled
            ? "GNF Sync paused: master switch is off"
            : !overview.enabled
              ? "Hydra Cloud"
              : overview.legacyRetired && !overview.pluginActive
                ? "GNF Sync paused: its extension is off"
                : overview.managedByPlugin
                  ? "Owned by GNF Sync (extension)"
                  : "Owned by GNF Sync (built in)"}
        </span>
      </div>

      <div className="save-sync__status-row">
        <span
          className={`save-sync__status ${
            overview?.folderConfigured
              ? "save-sync__status--ready"
              : "save-sync__status--setup"
          }`}
        >
          <span className="save-sync__status-dot" />
          {overview?.folderConfigured ? "Folder ready" : "Needs setup"}
        </span>
        <span className="save-sync__status">
          <span className="save-sync__status-dot" />
          {!overview?.masterEnabled
            ? "Paused for this PC"
            : !overview.engineActive
              ? "Paused: extension inactive"
              : overview.enabled
                ? "Automatic sync on"
                : "Automatic sync off"}
        </span>
        <span className="save-sync__status">
          <span className="save-sync__status-dot" />
          {overview?.backups.length ?? 0} snapshot
          {(overview?.backups.length ?? 0) === 1 ? "" : "s"}
        </span>
      </div>

      <div className="save-sync__folder">
        <CloudIcon size={16} />
        <div>
          <strong>
            {overview?.folderConfigured
              ? (FOLDER_PROVIDER_LABEL[overview.folderProvider ?? ""] ??
                "Synchronization folder")
              : "No folder selected"}
          </strong>
          <small>
            {overview?.folderPath ??
              "Pick a local, removable or already-synced folder."}
          </small>
          {overview?.folderConfigured && !overview.folderAvailable && (
            <span className="save-sync__warning">
              <AlertIcon size={12} />
              The folder is currently unavailable. Reconnect the drive before
              syncing.
            </span>
          )}
        </div>
      </div>

      <div className="save-sync__folder">
        <FileDirectoryIcon size={16} />
        <div>
          <strong>
            {overview?.customSavePath
              ? "Custom save file or folder"
              : "Save files found automatically"}
          </strong>
          <small>
            {overview?.customSavePath ??
              `Ludusavi looks for “${overview?.ludusaviName ?? game.title}” in its game database.`}
          </small>
          <small>
            Custom, itch and emulator games often need an explicit save file or
            folder. Choose the file for a single save, or the folder for a
            memory-card directory. GNF never guesses or overwrites silently.
          </small>
        </div>
      </div>

      {!isLoading &&
        overview &&
        overview.folderSuggestions.length > 0 &&
        (!overview.folderConfigured || !overview.folderProvider) && (
          <div className="save-sync__suggestions">
            <strong>Detected on this PC</strong>
            <small>
              These folders are already synced by your cloud client. Choosing
              one is free and needs no GNF account or subscription.
            </small>
            <div className="save-sync__path-actions">
              {overview.folderSuggestions.map((suggestion) => (
                <button
                  key={suggestion.id}
                  type="button"
                  className="save-sync__button save-sync__button--secondary"
                  disabled={isBusy}
                  title={suggestion.path}
                  onClick={() => void chooseSuggestedFolder(suggestion.id)}
                >
                  <CloudIcon size={16} />
                  Use {suggestion.label}
                </button>
              ))}
            </div>
          </div>
        )}

      <div className="save-sync__path-actions">
        <button
          type="button"
          className="save-sync__button save-sync__button--secondary"
          disabled={isBusy}
          onClick={() => void chooseSavePath("file")}
        >
          Choose save file
        </button>
        <button
          type="button"
          className="save-sync__button save-sync__button--secondary"
          disabled={isBusy}
          onClick={() => void chooseSavePath("folder")}
        >
          <FileDirectoryIcon size={16} />
          Choose save folder
        </button>
        {overview?.customSavePath && (
          <button
            type="button"
            className="save-sync__button save-sync__button--secondary"
            disabled={isBusy}
            onClick={() => void clearSavePath()}
          >
            Use automatic detection
          </button>
        )}
      </div>

      {overview?.folderConfigured && (
        <details className="save-sync__guide">
          <summary>Playing on a second PC?</summary>
          <p>
            Install GNF on the other PC and choose this same cloud-synced folder
            there. Both PCs can then back up and restore snapshots from it — no
            GNF account, pairing code or subscription is needed.
          </p>
          <p>
            Keep the folder online in your sync client on both PCs. A snapshot
            made on one PC appears as “Newer snapshot from another PC” on the
            other. GNF asks before restoring it and always keeps a safety
            backup.
          </p>
          <p>
            <strong>Conflict rule:</strong> newest snapshot wins by default.
            Restoring is always your explicit action. GNF never deletes the
            other PC&apos;s snapshots, so both machines keep their recovery
            history.
          </p>
          <button
            type="button"
            className="save-sync__button save-sync__button--secondary"
            disabled={isBusy}
            onClick={() => void openFolder()}
          >
            Open this sync folder
          </button>
        </details>
      )}

      {overview?.nativeCloudWarning && (
        <p className="save-sync__warning">
          <AlertIcon size={14} />
          {overview.nativeCloudWarning}
        </p>
      )}

      {overview?.lastRemoteFailure && (
        <p className="save-sync__warning">
          <AlertIcon size={14} />
          The last snapshot could not be completed at{" "}
          {new Date(overview.lastRemoteFailure.at).toLocaleString()}. Your local
          save is untouched and the game was not blocked. If the folder is
          reachable, retry; otherwise reconnect it and try again after the next
          session.
          <button
            type="button"
            className="save-sync__button save-sync__button--secondary"
            disabled={
              isBusy ||
              !overview.masterEnabled ||
              !overview.engineActive ||
              !overview.folderAvailable ||
              overview.gameRunning
            }
            onClick={() => void backupNow()}
          >
            Retry snapshot
          </button>
        </p>
      )}

      {error && (
        <p className="save-sync__error" role="alert">
          <AlertIcon size={14} />
          {error}
        </p>
      )}

      <section className="save-sync__actions">
        <label className="save-sync__toggle">
          <input
            type="checkbox"
            checked={overview?.enabled ?? game.freeSaveSyncEnabled ?? false}
            disabled={
              isBusy ||
              !overview?.folderConfigured ||
              !overview?.masterEnabled ||
              !overview?.engineActive
            }
            onChange={() => void toggleEnabled()}
          />
          <span>
            Automatic sync for this game
            <small>
              Creates a snapshot and keeps it in your folder. Off by default.
              While on, Hydra Cloud automatic sync is paused for this game.
            </small>
          </span>
        </label>
        <button
          type="button"
          className="save-sync__button"
          disabled={
            isBusy ||
            !overview?.folderConfigured ||
            !overview.folderAvailable ||
            !overview.masterEnabled ||
            !overview.engineActive ||
            overview.gameRunning
          }
          onClick={() => void backupNow()}
        >
          <SyncIcon size={16} className={isBusy ? "save-sync__spin" : ""} />
          {isBusy ? "Working…" : "Back up now"}
        </button>
      </section>

      <label className="save-sync__toggle save-sync__toggle--standalone">
        <input
          type="checkbox"
          checked={overview?.pullBeforeLaunch ?? false}
          disabled={
            isBusy ||
            !overview?.enabled ||
            !overview.masterEnabled ||
            !overview.engineActive ||
            !overview.folderConfigured
          }
          onChange={() => void togglePullBeforeLaunch()}
        />
        <span>
          Pull a newer snapshot before launch
          <small>
            When another PC saved more recently, restore that snapshot before
            the game starts. A safety snapshot is kept first, and the pull is
            skipped if local saves changed since the last snapshot; off by
            default.
          </small>
        </span>
      </label>

      {(overview?.perGameSettings ?? [])
        .filter(
          (setting) =>
            setting.type === "select" &&
            setting.key !== "enabled" &&
            setting.key !== "pullBeforeLaunch"
        )
        .map((setting) => {
          const value = String(
            overview?.gameSettings?.[setting.key] ??
              setting.default ??
              setting.options?.[0]?.value ??
              ""
          );
          return (
            <label
              key={setting.key}
              className="save-sync__toggle save-sync__toggle--standalone"
            >
              <span>
                {setting.label}
                {setting.description && <small>{setting.description}</small>}
              </span>
              <select
                value={value}
                disabled={
                  isBusy || !overview?.enabled || !overview.engineActive
                }
                onChange={(event) =>
                  void run(
                    () =>
                      window.electron.setFreeSaveSyncPluginSettings(
                        game.shop,
                        game.objectId,
                        {
                          ...(overview?.gameSettings ?? {}),
                          [setting.key]: event.target.value,
                        }
                      ),
                    "Save sync setting updated"
                  )
                }
              >
                {(setting.options ?? []).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          );
        })}

      {overview?.gameRunning && (
        <p className="save-sync__warning">
          <AlertIcon size={14} />
          This game is running. Close it before creating or restoring a
          snapshot.
        </p>
      )}

      {overview?.newerBackup && (
        <div className="save-sync__remote-newer">
          <CloudIcon size={16} />
          <div>
            <strong>Newer snapshot from another PC</strong>
            <small>
              {overview.newerBackup.hostname} saved on{" "}
              {new Date(overview.newerBackup.createdAt).toLocaleString()}.
              Review it in Snapshots, then restore when you are ready.
            </small>
            {overview.localChangedSinceBackup && (
              <small>
                Local saves changed since your last snapshot. Back up now before
                restoring, or the newer local progress stays only in this safety
                copy.
              </small>
            )}
          </div>
          <button
            type="button"
            className="save-sync__button save-sync__button--secondary"
            disabled={
              isBusy ||
              !overview.masterEnabled ||
              !overview.engineActive ||
              overview.gameRunning
            }
            onClick={() => setPendingRestore(overview.newerBackup!.id)}
          >
            Review restore
          </button>
        </div>
      )}

      <section className="save-sync__snapshots">
        <header>
          <h4>
            <HistoryIcon size={16} />
            Snapshots
          </h4>
          <span>{overview?.backups.length ?? 0}</span>
        </header>

        {overview && overview.backups.length === 0 ? (
          <div className="save-sync__empty">
            <p>No save snapshots yet.</p>
            <small>
              Back up once after making progress. Snapshots stay in your own
              storage.
            </small>
          </div>
        ) : (
          <ul className="save-sync__list">
            {overview?.backups.map((backup) => (
              <li key={backup.id} className="save-sync__snapshot">
                <div className="save-sync__snapshot-main">
                  <strong>{backup.label}</strong>
                  <small>
                    {new Date(backup.createdAt).toLocaleString()} ·{" "}
                    {backup.fileCount} file
                    {backup.fileCount === 1 ? "" : "s"} ·{" "}
                    {formatBytes(backup.totalBytes)} · {backup.hostname}
                  </small>
                </div>
                <div className="save-sync__snapshot-actions">
                  {pendingRestore === backup.id ? (
                    <button
                      type="button"
                      className="save-sync__button save-sync__button--danger"
                      disabled={
                        isBusy ||
                        !overview.masterEnabled ||
                        !overview.engineActive ||
                        overview.gameRunning
                      }
                      onClick={() => void restore(backup.id)}
                    >
                      Confirm restore
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="save-sync__button"
                      disabled={
                        isBusy ||
                        !overview.masterEnabled ||
                        !overview.engineActive ||
                        overview.gameRunning
                      }
                      onClick={() => setPendingRestore(backup.id)}
                    >
                      Restore
                    </button>
                  )}
                  {backup.fromThisMachine === false ? (
                    <span
                      className="save-sync__snapshot-remote"
                      title="GNF never deletes another PC's snapshots"
                    >
                      Other PC
                    </span>
                  ) : pendingDelete === backup.id ? (
                    <button
                      type="button"
                      className="save-sync__button save-sync__button--danger"
                      disabled={isBusy}
                      onClick={() => void remove(backup.id)}
                    >
                      Confirm delete
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="save-sync__icon-button"
                      title="Delete snapshot"
                      disabled={isBusy}
                      onClick={() => setPendingDelete(backup.id)}
                    >
                      <TrashIcon size={16} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="save-sync__footnote">
        Snapshots are stored as ordinary Ludusavi backups. GNF does not require
        an account for this feature and never uploads saves to a GNF server.
      </p>
    </div>
  );
}
