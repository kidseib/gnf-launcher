import { useCallback, useEffect, useState } from "react";
import { AlertIcon, CheckCircleFillIcon } from "@primer/octicons-react";
import { CloudIcon, HardDriveIcon } from "lucide-react";

import type { PluginSettingDefinition, SaveSyncSettingsSummary } from "@types";
import { useSettingsContext } from "@renderer/context/settings/settings.context";
import "./settings-context-save-sync.scss";

/**
 * Settings → Save sync.
 *
 * The per-game switches live in each game's options, which is fine once you
 * know where they are. This page answers the questions that come first: is a
 * save provider installed at all, is it on, where do snapshots go, and which
 * of the provider's settings apply to every game.
 */

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("save-sync/invalid-settings")) {
    return "That setting value was not accepted. Reload and try again.";
  }
  if (message.includes("not installed")) {
    return message.replace(
      /^Error invoking remote method '[^']+': Error: /,
      ""
    );
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

const FOLDER_PROVIDER_LABEL: Record<string, string> = {
  "google-drive": "Google Drive",
  onedrive: "OneDrive",
  dropbox: "Dropbox",
  icloud: "iCloud Drive",
  syncthing: "Syncthing",
  rclone: "Rclone mount",
};

export function SettingsContextSaveSync() {
  const { setCurrentCategoryId } = useSettingsContext();
  const [summary, setSummary] = useState<SaveSyncSettingsSummary | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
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
      setError(null);
    } catch (loadError) {
      setSummary(null);
      setError(describeError(loadError));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = async (
    run: () => Promise<SaveSyncSettingsSummary>,
    after?: (next: SaveSyncSettingsSummary) => void
  ) => {
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const next = await run();
      setSummary(next);
      after?.(next);
      setSaved(true);
    } catch (applyError) {
      setError(describeError(applyError));
    } finally {
      setBusy(false);
    }
  };

  const update = (key: string, value: string | boolean) => {
    const next = { ...values, [key]: value };
    setValues(next);
    void apply(() => window.electron.setSaveSyncSettings(next));
  };

  const renderSetting = (setting: PluginSettingDefinition) => {
    const value = values[setting.key];
    const id = `save-sync-${setting.key}`;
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
            disabled={busy || !summary?.active}
            onChange={(event) => update(setting.key, event.target.checked)}
          />
        ) : setting.type === "select" ? (
          <select
            id={id}
            value={typeof value === "string" ? value : ""}
            disabled={busy || !summary?.active}
            onChange={(event) => update(setting.key, event.target.value)}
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
            disabled={busy || !summary?.active}
            onChange={(event) => update(setting.key, event.target.value)}
          />
        )}
      </div>
    );
  };

  return (
    <div className="settings-context-save-sync">
      <header className="settings-context-save-sync__header">
        <CloudIcon size={22} />
        <div>
          <h3>Save sync</h3>
          <p>
            Back up a game's saves to a folder you already sync — Syncthing,
            Google Drive, OneDrive, a NAS — and restore them on another PC.
            Hydra Cloud stays available and is never replaced by this page.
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

      {!summary && !error && (
        <p className="settings-context-save-sync__muted">Checking…</p>
      )}

      {summary && !summary.installed && (
        <section className="settings-context-save-sync__card">
          <h4>No save provider installed</h4>
          <p className="settings-context-save-sync__muted">
            GNF Sync is the provider that saves games to a folder you control.
            Install it from Extensions, then come back here. Installing does not
            turn synchronization on.
          </p>
          <button
            type="button"
            className="settings-context-save-sync__primary"
            onClick={() => setCurrentCategoryId("plugins")}
          >
            Open Extensions
          </button>
        </section>
      )}

      {summary?.installed && (
        <section className="settings-context-save-sync__card">
          <div className="settings-context-save-sync__status">
            <span
              className={
                summary.active
                  ? "settings-context-save-sync__badge is-on"
                  : "settings-context-save-sync__badge"
              }
            >
              {summary.active ? (
                <>
                  <CheckCircleFillIcon size={12} /> Active
                </>
              ) : (
                "Turned off"
              )}
            </span>
            <strong>
              {summary.pluginName} v{summary.pluginVersion}
            </strong>
          </div>

          <div className="save-sync-setting">
            <div className="save-sync-setting__copy">
              <label htmlFor="save-sync-provider-enabled">
                Use GNF Sync for save backups
              </label>
              <small>
                Turning this off stops GNF Sync from backing up or restoring.
                Games you already opted in keep their choice, and turning it
                back on does not change Hydra Cloud.
              </small>
            </div>
            <input
              id="save-sync-provider-enabled"
              type="checkbox"
              checked={summary.enabled}
              disabled={busy}
              onChange={(event) =>
                void apply(() =>
                  window.electron.setSaveSyncEnabled(event.target.checked)
                )
              }
            />
          </div>

          {!summary.active && (
            <p className="settings-context-save-sync__muted">
              {summary.otherProviderPluginId
                ? `Another installed plugin (${summary.otherProviderPluginId}) currently owns save sync. Disable it in Extensions if you want GNF Sync to take over.`
                : "Turn GNF Sync on above to use it."}
            </p>
          )}
        </section>
      )}

      {summary?.installed && summary.definitions.length > 0 && (
        <section className="settings-context-save-sync__card">
          <h4>Settings for every game</h4>
          {summary.definitions.map(renderSetting)}
          {saved && !busy && (
            <p className="settings-context-save-sync__saved">
              <CheckCircleFillIcon size={12} /> Saved
            </p>
          )}
        </section>
      )}

      <section className="settings-context-save-sync__card">
        <h4>
          <HardDriveIcon size={16} /> Where snapshots go
        </h4>
        <p className="settings-context-save-sync__muted">
          Snapshots are stored in a folder you choose per game, so you can point
          them at any folder a sync client already watches. Choose that folder
          from the game's options → Saves, next to the backup and restore
          buttons.
        </p>
        <div className="settings-context-save-sync__providers">
          {Object.entries(FOLDER_PROVIDER_LABEL).map(([id, label]) => (
            <span key={id}>{label}</span>
          ))}
        </div>
      </section>

      <section className="settings-context-save-sync__card">
        <h4>Which manager owns each game</h4>
        <p className="settings-context-save-sync__muted">
          Each game's options show whether GNF Sync, another provider or Hydra
          Cloud owns its saves, and every per-game switch lives there too.
        </p>
        <button
          type="button"
          className="settings-context-save-sync__primary"
          onClick={() => setCurrentCategoryId("plugins")}
        >
          See installed extensions
        </button>
      </section>
    </div>
  );
}
