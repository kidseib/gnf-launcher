import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertIcon,
  CheckCircleFillIcon,
  FileDirectoryIcon,
  SyncIcon,
} from "@primer/octicons-react";
import { CloudIcon, HardDriveIcon, SearchIcon } from "lucide-react";

import type {
  PluginSettingDefinition,
  SaveSyncDashboard,
  SaveSyncDashboardGame,
  SaveSyncLocationTest,
  SaveSyncSettingsSummary,
} from "@types";
import { describeSaveSyncState } from "../../../../shared/plugins/save-sync-state.js";
import {
  getHydraAutomaticSyncWarning,
  resolveHydraAutomaticSync,
} from "../../../../shared/plugins/save-sync-hydra.js";
import { useSettingsContext } from "@renderer/context/settings/settings.context";
import "./settings-context-save-sync.scss";

const FOLDER_PROVIDER_LABEL: Record<string, string> = {
  "google-drive": "Google Drive",
  onedrive: "OneDrive",
  dropbox: "Dropbox",
  icloud: "iCloud Drive",
  syncthing: "Syncthing",
  rclone: "Rclone mount",
};

const SHOP_LABEL: Record<string, string> = {
  steam: "Steam",
  epic: "Epic",
  itch: "itch.io",
  custom: "Custom",
  launchbox: "Classics",
};

const describeError = (error: unknown) => {
  const message = (
    error instanceof Error ? error.message : String(error)
  ).replace(/^Error invoking remote method '[^']+': Error: /, "");
  if (message.includes("save-sync/remote-snapshot-protected")) {
    return "This snapshot belongs to another PC. GNF never deletes another PC's snapshots; remove it on the machine that wrote it if you really need to.";
  }
  if (message.includes("save-sync/folder-unreachable")) {
    return message.split(": ").slice(1).join(": ");
  }
  if (message.includes("save-sync/folder-not-configured")) {
    return "Choose a save folder first.";
  }
  if (message.includes("save-sync/game-running")) {
    return "Close the game before taking or restoring a snapshot.";
  }
  if (message.includes("save-sync/no-saves")) {
    return "No save files were found for this game. Play it once, then retry.";
  }
  if (message.includes("save-sync/folder-not-writable")) {
    return "That folder cannot be written to. Choose another folder or fix its permissions.";
  }
  if (message.includes("save-sync/snapshot-exists")) {
    return "A snapshot with that exact timestamp already exists. Try again.";
  }
  if (message.includes("not installed")) {
    return "The signed GNF Sync extension is not installed. The built-in Save Sync still works.";
  }
  return message;
};

const formatFailureReason = (reason: string) => {
  const message = reason.toLowerCase();
  if (message.includes("folder-unreachable"))
    return "the folder is unreachable";
  if (
    message.includes("folder-not-writable") ||
    message.includes("eacces") ||
    message.includes("eperm")
  ) {
    return "the folder is not writable";
  }
  if (message.includes("snapshot-exists")) {
    return "a snapshot with the same timestamp already exists";
  }
  if (message.includes("no-saves")) return "no save files were found";
  return "the snapshot could not be written";
};

const formatWhen = (value: string | null) => {
  if (!value) return "never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "never" : date.toLocaleString();
};

export function SettingsContextSaveSync() {
  const { setCurrentCategoryId } = useSettingsContext();
  const [dashboard, setDashboard] = useState<SaveSyncDashboard | null>(null);
  const [summary, setSummary] = useState<SaveSyncSettingsSummary | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<SaveSyncLocationTest | null>(
    null
  );
  const [search, setSearch] = useState("");
  const [enabledOnly, setEnabledOnly] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextDashboard, nextSummary] = await Promise.all([
        window.electron.getSaveSyncDashboard(),
        window.electron.getSaveSyncSettings().catch(() => null),
      ]);
      setDashboard(nextDashboard);
      setSummary(nextSummary);
      if (nextSummary) {
        setValues(
          Object.fromEntries(
            Object.entries(nextSummary.values).map(([key, value]) => [
              key,
              typeof value === "number" ? String(value) : value,
            ])
          ) as Record<string, string | boolean>
        );
      }
      setError(null);
    } catch (loadError) {
      setDashboard(null);
      setError(describeError(loadError));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runDashboard = useCallback(
    async (action: () => Promise<SaveSyncDashboard>) => {
      setBusy(true);
      setSaved(false);
      setError(null);
      setTestResult(null);
      try {
        setDashboard(await action());
        setSaved(true);
      } catch (actionError) {
        setError(describeError(actionError));
        // A failed remote snapshot is recorded in the main process. Reload
        // the dashboard so the retry warning and folder state appear too.
        await window.electron
          .getSaveSyncDashboard()
          .then(setDashboard)
          .catch(() => {});
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const refreshSummary = useCallback(async () => {
    try {
      const next = await window.electron.getSaveSyncSettings();
      setSummary(next);
      setValues(
        Object.fromEntries(
          Object.entries(next.values).map(([key, value]) => [
            key,
            typeof value === "number" ? String(value) : value,
          ])
        ) as Record<string, string | boolean>
      );
    } catch {
      // The dashboard remains usable when the optional extension is absent.
    }
  }, []);

  const toggleMaster = async (enabled: boolean) => {
    await runDashboard(() => window.electron.setSaveSyncMasterEnabled(enabled));
    await refreshSummary();
  };

  const toggleGame = (game: SaveSyncDashboardGame) =>
    runDashboard(() =>
      window.electron.setSaveSyncGameEnabled(
        game.shop,
        game.objectId,
        !game.enabled
      )
    );

  const retryGame = (game: SaveSyncDashboardGame) =>
    runDashboard(() =>
      window.electron.retrySaveSyncGame(game.shop, game.objectId)
    );

  const chooseFolder = () =>
    runDashboard(() => window.electron.selectSaveSyncFolder());

  const chooseSuggested = (suggestionId: string) =>
    runDashboard(() =>
      window.electron.selectSaveSyncSuggestedFolder(suggestionId)
    );

  const testFolder = async () => {
    if (!dashboard?.folderPath || busy) return;
    setBusy(true);
    setError(null);
    setTestResult(null);
    try {
      const result = await window.electron.testSaveSyncFolder(
        dashboard.folderPath
      );
      setTestResult(result);
      if (result.ok) {
        // The cached availability may have been stale while a drive was
        // reconnecting. Refresh retry controls after a successful probe.
        await window.electron
          .getSaveSyncDashboard()
          .then(setDashboard)
          .catch(() => {});
      }
    } catch (testError) {
      setError(describeError(testError));
    } finally {
      setBusy(false);
    }
  };

  const openFolder = async () => {
    try {
      await window.electron.openSaveSyncFolder();
    } catch (openError) {
      setError(describeError(openError));
    }
  };

  // Every plugin-settings write restarts its host, so text is flushed after a
  // pause, on blur and when leaving the page. Switches and selects apply now.
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingValues = useRef<Record<string, string | boolean> | null>(null);

  const applySummary = useCallback(
    async (run: () => Promise<SaveSyncSettingsSummary>) => {
      setBusy(true);
      setSaved(false);
      setError(null);
      try {
        const next = await run();
        setSummary(next);
        setValues(
          Object.fromEntries(
            Object.entries(next.values).map(([key, value]) => [
              key,
              typeof value === "number" ? String(value) : value,
            ])
          ) as Record<string, string | boolean>
        );
        setSaved(true);
      } catch (applyError) {
        setError(describeError(applyError));
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const flushPending = useCallback(() => {
    if (pendingTimer.current) {
      clearTimeout(pendingTimer.current);
      pendingTimer.current = null;
    }
    const next = pendingValues.current;
    pendingValues.current = null;
    if (!next) return;
    void applySummary(() => window.electron.setSaveSyncSettings(next));
  }, [applySummary]);

  useEffect(() => () => flushPending(), [flushPending]);

  const updateSetting = (
    key: string,
    value: string | boolean,
    deferred = false
  ) => {
    const next = { ...values, [key]: value };
    setValues(next);

    if (!deferred) {
      pendingValues.current = null;
      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = null;
      void applySummary(() => window.electron.setSaveSyncSettings(next));
      return;
    }

    pendingValues.current = next;
    if (pendingTimer.current) clearTimeout(pendingTimer.current);
    pendingTimer.current = setTimeout(flushPending, 600);
  };

  const renderSetting = (setting: PluginSettingDefinition) => {
    const value = values[setting.key];
    const id = `save-sync-${setting.key}`;
    const disabled =
      busy || !summary?.active || dashboard?.state.status !== "on";
    return (
      <div key={setting.key} className="save-sync-setting">
        <div className="save-sync-setting__copy">
          <label htmlFor={id}>{setting.label}</label>
          {setting.description && <small>{setting.description}</small>}
        </div>
        {setting.type === "boolean" ? (
          <input
            id={id}
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(event) =>
              updateSetting(setting.key, event.target.checked)
            }
          />
        ) : setting.type === "select" ? (
          <select
            id={id}
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            onChange={(event) => updateSetting(setting.key, event.target.value)}
          >
            {(setting.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={id}
            type="text"
            maxLength={2000}
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            onChange={(event) =>
              updateSetting(setting.key, event.target.value, true)
            }
            onBlur={flushPending}
          />
        )}
      </div>
    );
  };

  const query = search.trim().toLowerCase();
  const filteredGames = (dashboard?.games ?? []).filter((game) => {
    if (enabledOnly && !game.enabled) return false;
    if (!query) return true;
    return (
      game.title.toLowerCase().includes(query) ||
      game.objectId.toLowerCase().includes(query) ||
      (SHOP_LABEL[game.shop] ?? game.shop).toLowerCase().includes(query)
    );
  });
  const visibleGames = filteredGames.slice(0, 200);
  const saveSyncState = dashboard?.state;
  const masterEnabled = saveSyncState?.masterEnabled === true;
  const saveSyncStatus = saveSyncState?.status ?? "paused";
  const folderReady = dashboard?.folderConfigured === true;
  const stateDescription = saveSyncState
    ? describeSaveSyncState(
        saveSyncState,
        summary?.pluginName
          ? `${summary.pluginName} v${summary.pluginVersion}`
          : null
      )
    : null;
  const masterOffWarning =
    dashboard && saveSyncState
      ? getHydraAutomaticSyncWarning(
          saveSyncState,
          resolveHydraAutomaticSync(
            saveSyncState,
            true,
            dashboard.folderAvailable
          ),
          true,
          "custom"
        )
      : null;

  return (
    <div className="settings-context-save-sync">
      <header className="settings-context-save-sync__header">
        <CloudIcon size={22} />
        <div>
          <h3>Personal save backups</h3>
          <p>
            Free personal save backups, without an account or a GNF server.
            Point GNF at a folder you already control — Google Drive, OneDrive,
            Dropbox, Syncthing or a mounted NAS — and it writes ordinary
            snapshots there. Hydra Cloud stays available and is never replaced.
          </p>
        </div>
      </header>

      {error && (
        <p className="settings-context-save-sync__error" role="alert">
          <AlertIcon size={14} /> {error}
          <button type="button" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}

      {isLoading && !dashboard && (
        <p className="settings-context-save-sync__muted">Checking…</p>
      )}

      {dashboard && (
        <>
          <section className="settings-context-save-sync__card">
            <div className="settings-context-save-sync__status">
              <span
                className={
                  saveSyncStatus === "on"
                    ? "settings-context-save-sync__badge is-on"
                    : saveSyncStatus === "paused"
                      ? "settings-context-save-sync__badge is-warning"
                      : "settings-context-save-sync__badge"
                }
              >
                {saveSyncStatus === "on" ? (
                  <>
                    <CheckCircleFillIcon size={12} /> {stateDescription?.badge}
                  </>
                ) : (
                  stateDescription?.badge
                )}
              </span>
              <strong>{stateDescription?.manager}</strong>
              <span className="settings-context-save-sync__muted">
                {dashboard.enabledGameCount} game
                {dashboard.enabledGameCount === 1 ? "" : "s"} opted in
              </span>
            </div>

            {saveSyncStatus === "off" && masterOffWarning && (
              <p className="settings-context-save-sync__muted">
                {masterOffWarning}
              </p>
            )}

            <div className="save-sync-setting">
              <div className="save-sync-setting__copy">
                <label htmlFor="save-sync-master-enabled">
                  Save Sync for this PC
                </label>
                <small>
                  Turning this off stops every automatic snapshot, manual backup
                  and restore for every game, including the after-exit hook. The
                  game&apos;s own saves stay exactly where they are; per-game
                  choices are kept for when you turn it back on.
                </small>
              </div>
              <input
                id="save-sync-master-enabled"
                type="checkbox"
                checked={masterEnabled}
                disabled={busy}
                onChange={(event) => void toggleMaster(event.target.checked)}
              />
            </div>

            {stateDescription?.note &&
              !summary?.otherProviderPluginId &&
              saveSyncStatus !== "off" && (
                <p
                  className={
                    stateDescription.tone === "warning"
                      ? "settings-context-save-sync__warning"
                      : "settings-context-save-sync__muted"
                  }
                >
                  {stateDescription.tone === "warning" && (
                    <AlertIcon size={14} />
                  )}{" "}
                  {stateDescription.note}
                  {saveSyncState?.extensionStatus !== "not-installed" &&
                    saveSyncState?.extensionStatus !== "unknown" && (
                      <button
                        type="button"
                        className="settings-context-save-sync__inline-button"
                        onClick={() => setCurrentCategoryId("plugins")}
                      >
                        Open Extensions
                      </button>
                    )}
                  {saveSyncStatus === "paused" &&
                    !saveSyncState?.engineActive &&
                    (saveSyncState?.extensionStatus === "removed" ||
                      saveSyncState?.extensionStatus === "installed-disabled" ||
                      saveSyncState?.extensionStatus ===
                        "installed-enabled") && (
                      <button
                        type="button"
                        className="settings-context-save-sync__inline-button"
                        disabled={busy}
                        onClick={() =>
                          void runDashboard(() =>
                            window.electron.resumeSaveSyncBuiltIn()
                          )
                        }
                      >
                        Use built-in Save Sync
                      </button>
                    )}
                </p>
              )}

            {summary?.installed &&
              !summary.active &&
              saveSyncStatus === "paused" &&
              summary.otherProviderPluginId && (
                <p className="settings-context-save-sync__muted">
                  Another installed extension ({summary.otherProviderPluginId})
                  currently owns save sync. Disable it in Extensions before GNF
                  Sync can take over.
                  <button
                    type="button"
                    className="settings-context-save-sync__inline-button"
                    onClick={() => setCurrentCategoryId("plugins")}
                  >
                    Open Extensions
                  </button>
                </p>
              )}
          </section>

          <section className="settings-context-save-sync__card">
            <h4>
              <HardDriveIcon size={16} /> Save location
            </h4>
            {folderReady ? (
              <>
                <div className="settings-context-save-sync__folder">
                  <div>
                    <strong>
                      {FOLDER_PROVIDER_LABEL[dashboard.folderProvider ?? ""] ??
                        "Folder you control"}
                    </strong>
                    <small>{dashboard.folderPath}</small>
                  </div>
                  <span
                    className={
                      dashboard.folderAvailable
                        ? "settings-context-save-sync__badge is-on"
                        : "settings-context-save-sync__badge is-warning"
                    }
                  >
                    {dashboard.folderAvailable ? "Reachable" : "Unavailable"}
                  </span>
                </div>
                {!dashboard.folderAvailable && (
                  <p className="settings-context-save-sync__warning">
                    <AlertIcon size={14} /> The folder is unreachable right now.
                    Games still save locally; remote snapshots are skipped and
                    listed below so you can retry after reconnecting the drive.
                  </p>
                )}
                <div className="settings-context-save-sync__actions">
                  <button
                    type="button"
                    className="settings-context-save-sync__secondary"
                    disabled={busy}
                    onClick={() => void chooseFolder()}
                  >
                    <FileDirectoryIcon size={16} /> Change folder
                  </button>
                  <button
                    type="button"
                    className="settings-context-save-sync__secondary"
                    disabled={busy}
                    onClick={() => void testFolder()}
                  >
                    <SyncIcon size={16} /> Test this location
                  </button>
                  <button
                    type="button"
                    className="settings-context-save-sync__secondary"
                    disabled={busy}
                    onClick={() => void openFolder()}
                  >
                    Open folder
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="settings-context-save-sync__muted">
                  No folder selected yet. Choose a local, removable or
                  provider-synced folder. GNF tests it by writing a small probe
                  file, flushing it and reading it back before trusting it.
                </p>
                <button
                  type="button"
                  className="settings-context-save-sync__primary"
                  disabled={busy}
                  onClick={() => void chooseFolder()}
                >
                  <FileDirectoryIcon size={16} /> Choose folder
                </button>
              </>
            )}

            {testResult && (
              <p
                className={
                  testResult.ok
                    ? "settings-context-save-sync__saved"
                    : "settings-context-save-sync__error"
                }
                role={testResult.ok ? undefined : "alert"}
              >
                {testResult.ok ? (
                  <CheckCircleFillIcon size={12} />
                ) : (
                  <AlertIcon size={12} />
                )}{" "}
                {testResult.message}
              </p>
            )}

            {dashboard.folderSuggestions.length > 0 &&
              (!folderReady || !dashboard.folderProvider) && (
                <div className="settings-context-save-sync__suggestions">
                  <strong>Detected on this PC</strong>
                  <small>
                    Folders a desktop sync client already watches. No sign-in,
                    password or provider API is used by GNF.
                  </small>
                  <div className="settings-context-save-sync__actions">
                    {dashboard.folderSuggestions.map((suggestion) => (
                      <button
                        key={suggestion.id}
                        type="button"
                        className="settings-context-save-sync__secondary"
                        title={suggestion.path}
                        disabled={busy}
                        onClick={() => void chooseSuggested(suggestion.id)}
                      >
                        <CloudIcon size={16} /> Use {suggestion.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

            {folderReady && (
              <p className="settings-context-save-sync__muted">
                The save file or folder for one game is chosen in that
                game&apos;s Options → Save sync, next to its snapshots. This
                page and that panel read the same record.
              </p>
            )}
          </section>

          <section className="settings-context-save-sync__card">
            <div className="settings-context-save-sync__list-header">
              <h4>Games</h4>
              <label className="settings-context-save-sync__filter">
                <input
                  type="checkbox"
                  checked={enabledOnly}
                  onChange={(event) => setEnabledOnly(event.target.checked)}
                />
                Only opted-in
              </label>
            </div>
            <p className="settings-context-save-sync__muted">
              Each switch is the same per-game binding the game&apos;s Options
              panel uses. Snapshots, restore and a manual save-path override
              stay in that panel so a large library is manageable here.
            </p>

            <div className="settings-context-save-sync__search">
              <SearchIcon size={16} />
              <input
                type="search"
                value={search}
                placeholder="Find a game by title, shop or id"
                aria-label="Find a game"
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            {filteredGames.length === 0 ? (
              <p className="settings-context-save-sync__muted">
                No games match this filter.
              </p>
            ) : (
              <ul className="settings-context-save-sync__games">
                {visibleGames.map((game) => {
                  const key = `${game.shop}:${game.objectId}`;
                  return (
                    <li key={key} className="settings-context-save-sync__game">
                      <div className="settings-context-save-sync__game-copy">
                        <strong>{game.title}</strong>
                        <small>
                          {SHOP_LABEL[game.shop] ?? game.shop} ·{" "}
                          {game.enabled
                            ? `Last snapshot ${formatWhen(game.lastBackupAt)}`
                            : "Not backed up"}
                        </small>
                        {game.lastRemoteFailure && (
                          <span className="settings-context-save-sync__warning">
                            <AlertIcon size={12} /> The last snapshot could not
                            be completed because{" "}
                            {formatFailureReason(game.lastRemoteFailure.reason)}
                            . Your local save is untouched.
                            <button
                              type="button"
                              className="settings-context-save-sync__inline-button"
                              disabled={
                                busy ||
                                saveSyncStatus !== "on" ||
                                !dashboard.folderAvailable
                              }
                              onClick={() => void retryGame(game)}
                            >
                              Retry
                            </button>
                          </span>
                        )}
                      </div>
                      <label className="settings-context-save-sync__switch">
                        <input
                          type="checkbox"
                          checked={game.enabled}
                          disabled={
                            busy || saveSyncStatus !== "on" || !folderReady
                          }
                          aria-label={`Sync ${game.title}`}
                          onChange={() => void toggleGame(game)}
                        />
                        <span>{game.enabled ? "On" : "Off"}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {filteredGames.length > visibleGames.length && (
              <p className="settings-context-save-sync__muted">
                Showing {visibleGames.length} of {filteredGames.length} games.
                Search to narrow the list.
              </p>
            )}
            {saved && !busy && (
              <p className="settings-context-save-sync__saved">
                <CheckCircleFillIcon size={12} /> Saved
              </p>
            )}
          </section>

          <section className="settings-context-save-sync__card">
            <h4>Two PCs, one game</h4>
            <p className="settings-context-save-sync__muted">
              Newest snapshot wins by default: GNF offers the newest non-safety
              snapshot from either PC. Restoring is always an explicit action.
              With pre-launch pull enabled for a game, the newest snapshot is
              restored before launch only when local saves have not changed;
              otherwise GNF asks you to back up first. It never deletes the
              other PC&apos;s snapshots.
            </p>
          </section>

          {summary?.installed &&
            summary.active &&
            saveSyncState?.manager === "extension" &&
            saveSyncStatus === "on" &&
            summary.definitions.length > 0 && (
              <section className="settings-context-save-sync__card">
                <h4>Extension settings for every game</h4>
                {summary.definitions.map(renderSetting)}
                {saved && !busy && (
                  <p className="settings-context-save-sync__saved">
                    <CheckCircleFillIcon size={12} /> Saved
                  </p>
                )}
              </section>
            )}

          <section className="settings-context-save-sync__card">
            <h4>Which manager owns each game</h4>
            <p className="settings-context-save-sync__muted">
              A game&apos;s Options → Save sync shows whether GNF Sync, another
              provider or Hydra Cloud owns its saves. Official Hydra Cloud is
              preserved; while GNF Sync is on for a game its automatic Hydra
              Cloud sync stays paused, and manual Hydra Cloud actions remain.
            </p>
            <button
              type="button"
              className="settings-context-save-sync__secondary"
              onClick={() => setCurrentCategoryId("plugins")}
            >
              See installed extensions
            </button>
          </section>
        </>
      )}
    </div>
  );
}
