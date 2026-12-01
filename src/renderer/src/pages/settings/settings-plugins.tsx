import { useCallback, useEffect, useState } from "react";
import {
  AlertIcon,
  DownloadIcon,
  PlugIcon,
  ShieldLockIcon,
  SyncIcon,
  TrashIcon,
  UploadIcon,
} from "@primer/octicons-react";
import { useLibrary, useToast } from "@renderer/hooks";
import type {
  InstalledPlugin,
  PluginSettingDefinition,
  PluginSettingValue,
} from "@types";
import "./settings-plugins.scss";

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("plugin/unsigned-not-allowed")) {
    return "This package is unsigned. Enable unsigned plugins below only if you trust its source.";
  }
  if (message.includes("plugin/signature-invalid")) {
    return "The package signature is invalid. It was not installed.";
  }
  if (message.includes("plugin/manifest-incompatible-sdk")) {
    return "This plugin needs a newer Hydra plugin SDK.";
  }
  if (message.includes("plugin/downgrade-not-allowed")) {
    return "A newer version is already installed. Use rollback instead.";
  }
  if (message.includes("plugin/secure-storage-unavailable")) {
    return "The operating system credential store is unavailable, so this plugin cannot store credentials securely.";
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

const permissionLabel = (permission: string) => {
  if (permission === "library:read") return "Read your library";
  if (permission === "credentials:own")
    return "Store its own encrypted credentials";
  if (permission === "ui:settings-panel") return "Add settings controls";
  if (permission.startsWith("library:import:")) {
    return `Import ${permission.slice("library:import:".length)} games`;
  }
  if (permission.startsWith("network:https:")) {
    return `Network: ${permission.slice("network:https:".length)}`;
  }
  return permission;
};

function PluginSettingsForm({
  plugin,
  onSaved,
  onError,
}: Readonly<{
  plugin: InstalledPlugin;
  onSaved: () => Promise<void>;
  onError: (message: string) => void;
}>) {
  const definitions = plugin.manifest.settings ?? [];
  const [values, setValues] = useState<Record<string, PluginSettingValue>>(
    () => ({ ...(plugin.settings ?? {}) })
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues({ ...(plugin.settings ?? {}) });
  }, [plugin.digest, plugin.settings]);

  if (definitions.length === 0) return null;

  const update = (key: string, value: PluginSettingValue) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    setSaving(true);
    try {
      await window.electron.setPluginSettings(plugin.manifest.id, values);
      await onSaved();
    } catch (saveError) {
      onError(describeError(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-plugins__settings">
      <strong>Plugin settings</strong>
      {definitions.map((setting: PluginSettingDefinition) => {
        const value = values[setting.key];
        const id = `${plugin.manifest.id}-${setting.key}`;
        return (
          <label key={setting.key} className="settings-plugins__setting">
            <span>
              {setting.label}
              {setting.description && <small>{setting.description}</small>}
            </span>
            {setting.type === "boolean" ? (
              <input
                id={id}
                type="checkbox"
                checked={value === true}
                disabled={saving}
                onChange={(event) => update(setting.key, event.target.checked)}
              />
            ) : setting.type === "select" ? (
              <select
                id={id}
                value={typeof value === "string" ? value : ""}
                disabled={saving}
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
                disabled={saving}
                onChange={(event) => update(setting.key, event.target.value)}
              />
            )}
          </label>
        );
      })}
      <button
        type="button"
        className="settings-plugins__button"
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? "Saving…" : "Save settings"}
      </button>
    </div>
  );
}

export function SettingsPlugins() {
  const { updateLibrary } = useLibrary();
  const { showSuccessToast, showErrorToast } = useToast();
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [allowUnsigned, setAllowUnsigned] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [busyPluginId, setBusyPluginId] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [installed, unsignedSetting] = await Promise.all([
        window.electron.getPlugins(),
        window.electron.getPluginUnsignedSetting(),
      ]);
      setPlugins(installed);
      setAllowUnsigned(unsignedSetting);
      setError(null);
    } catch (loadError) {
      setError(describeError(loadError));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return window.electron.onPluginsUpdated(() => {
      void load();
    });
  }, [load]);

  const install = async (fromFolder: boolean) => {
    setInstalling(true);
    setError(null);
    try {
      const installed = fromFolder
        ? await window.electron.installPluginFromFolder()
        : await window.electron.installPlugin();
      if (installed) {
        showSuccessToast(`${installed.manifest.name} installed`);
        await load();
      }
    } catch (installError) {
      const message = describeError(installError);
      setError(message);
      showErrorToast(message);
    } finally {
      setInstalling(false);
    }
  };

  const togglePlugin = async (plugin: InstalledPlugin) => {
    setBusyPluginId(plugin.manifest.id);
    setError(null);
    try {
      await window.electron.setPluginEnabled(
        plugin.manifest.id,
        !plugin.enabled
      );
      await load();
    } catch (toggleError) {
      setError(describeError(toggleError));
    } finally {
      setBusyPluginId(null);
    }
  };

  const importProvider = async (pluginId: string, providerId: string) => {
    setBusyPluginId(pluginId);
    setError(null);
    try {
      const result = await window.electron.importPluginProvider(
        pluginId,
        providerId
      );
      await updateLibrary();
      showSuccessToast(
        `Imported ${result.total} games (${result.added} new, ${result.updated} updated, ${result.skipped} previously removed).`
      );
    } catch (importError) {
      const message = describeError(importError);
      setError(message);
      showErrorToast(message);
    } finally {
      setBusyPluginId(null);
    }
  };

  const uninstall = async (pluginId: string) => {
    setBusyPluginId(pluginId);
    setError(null);
    try {
      await window.electron.uninstallPlugin(pluginId);
      setPendingRemoval(null);
      await load();
    } catch (uninstallError) {
      setError(describeError(uninstallError));
    } finally {
      setBusyPluginId(null);
    }
  };

  const rollback = async (pluginId: string) => {
    setBusyPluginId(pluginId);
    setError(null);
    try {
      const rolledBack = await window.electron.rollbackPlugin(pluginId);
      showSuccessToast(
        `${rolledBack.manifest.name} rolled back to ${rolledBack.manifest.version}`
      );
      await load();
    } catch (rollbackError) {
      setError(describeError(rollbackError));
    } finally {
      setBusyPluginId(null);
    }
  };

  const changeUnsignedSetting = async (value: boolean) => {
    setAllowUnsigned(value);
    try {
      await window.electron.setPluginUnsignedSetting(value);
    } catch (settingError) {
      setAllowUnsigned(!value);
      setError(describeError(settingError));
    }
  };

  return (
    <div className="settings-plugins">
      <section className="settings-plugins__intro">
        <div>
          <h3>Plugins</h3>
          <p>
            Plugins run in a separate Hydra process and receive only the
            permissions shown here. Install, update and remove them without
            rebuilding Hydra.
          </p>
        </div>
        <div className="settings-plugins__install-actions">
          <button
            type="button"
            className="settings-plugins__button"
            disabled={installing}
            onClick={() => void install(false)}
          >
            <UploadIcon size={16} />
            {installing ? "Installing…" : "Install package"}
          </button>
          <button
            type="button"
            className="settings-plugins__button settings-plugins__button--secondary"
            disabled={installing}
            onClick={() => void install(true)}
          >
            <PlugIcon size={16} />
            Load folder
          </button>
        </div>
      </section>

      <label className="settings-plugins__unsigned-toggle">
        <input
          type="checkbox"
          checked={allowUnsigned}
          onChange={(event) => void changeUnsignedSetting(event.target.checked)}
        />
        <span>
          Allow unsigned plugins
          <small>
            Signed packages with a trusted key are marked verified. Leave this
            off unless you are developing a plugin or fully trust the file.
          </small>
        </span>
      </label>

      {error && (
        <div className="settings-plugins__error" role="alert">
          <AlertIcon size={16} />
          <span>{error}</span>
        </div>
      )}

      {isLoading ? (
        <p className="settings-plugins__empty">Loading plugins…</p>
      ) : plugins.length === 0 ? (
        <div className="settings-plugins__empty">
          <PlugIcon size={24} />
          <strong>No plugins installed</strong>
          <p>
            Install a signed <code>.hydraplugin</code> package to add a provider
            without replacing Hydra. The package format and SDK are documented
            in <code>docs/PLUGINS.md</code>.
          </p>
        </div>
      ) : (
        <div className="settings-plugins__list">
          {plugins.map((plugin) => {
            const isBusy = busyPluginId === plugin.manifest.id;
            return (
              <article
                key={plugin.manifest.id}
                className={`settings-plugins__card ${
                  plugin.enabled ? "" : "settings-plugins__card--disabled"
                }`}
              >
                <header className="settings-plugins__card-header">
                  <div className="settings-plugins__card-title">
                    <h4>{plugin.manifest.name}</h4>
                    <span>v{plugin.manifest.version}</span>
                    <span
                      className={`settings-plugins__trust settings-plugins__trust--${plugin.trust}`}
                    >
                      {plugin.trust === "verified" ? (
                        <ShieldLockIcon size={12} />
                      ) : (
                        <AlertIcon size={12} />
                      )}
                      {plugin.trust}
                    </span>
                  </div>
                  <div className="settings-plugins__card-controls">
                    <label className="settings-plugins__switch">
                      <input
                        type="checkbox"
                        checked={plugin.enabled}
                        disabled={isBusy}
                        onChange={() => void togglePlugin(plugin)}
                      />
                      <span>{plugin.enabled ? "Enabled" : "Disabled"}</span>
                    </label>
                    {plugin.canRollback && (
                      <button
                        type="button"
                        className="settings-plugins__icon-button"
                        title="Roll back to the previous version"
                        disabled={isBusy}
                        onClick={() => void rollback(plugin.manifest.id)}
                      >
                        <SyncIcon size={16} />
                      </button>
                    )}
                    {pendingRemoval === plugin.manifest.id ? (
                      <button
                        type="button"
                        className="settings-plugins__button settings-plugins__button--danger"
                        disabled={isBusy}
                        onClick={() => void uninstall(plugin.manifest.id)}
                      >
                        Confirm remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="settings-plugins__icon-button"
                        title="Remove plugin"
                        disabled={isBusy}
                        onClick={() => setPendingRemoval(plugin.manifest.id)}
                      >
                        <TrashIcon size={16} />
                      </button>
                    )}
                  </div>
                </header>

                <p className="settings-plugins__plugin-id">
                  {plugin.manifest.id}
                </p>
                {plugin.manifest.description && (
                  <p>{plugin.manifest.description}</p>
                )}

                {plugin.error && (
                  <p className="settings-plugins__plugin-error">
                    <AlertIcon size={14} />
                    {plugin.error}
                  </p>
                )}

                <div className="settings-plugins__permissions">
                  {plugin.manifest.permissions.map((permission) => (
                    <span key={permission}>{permissionLabel(permission)}</span>
                  ))}
                </div>

                <PluginSettingsForm
                  plugin={plugin}
                  onSaved={load}
                  onError={(message) => {
                    setError(message);
                    showErrorToast(message);
                  }}
                />

                {plugin.manifest.providers &&
                  plugin.manifest.providers.length > 0 && (
                    <div className="settings-plugins__providers">
                      {plugin.manifest.providers.map((provider) => (
                        <div
                          key={provider.id}
                          className="settings-plugins__provider"
                        >
                          <div>
                            <strong>{provider.name}</strong>
                            <small>
                              {provider.shop} provider
                              {plugin.activeProviders.includes(provider.id)
                                ? " · running"
                                : " · idle"}
                            </small>
                          </div>
                          <button
                            type="button"
                            className="settings-plugins__button"
                            disabled={!plugin.enabled || isBusy}
                            onClick={() =>
                              void importProvider(
                                plugin.manifest.id,
                                provider.id
                              )
                            }
                          >
                            {isBusy ? (
                              <SyncIcon size={16} />
                            ) : (
                              <DownloadIcon size={16} />
                            )}
                            {isBusy ? "Importing…" : "Import library"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                <footer className="settings-plugins__footer">
                  <span>
                    Installed{" "}
                    {new Date(plugin.installedAt).toLocaleDateString()}
                  </span>
                  <code title="Package SHA-256">
                    {plugin.digest.slice(0, 16)}…
                  </code>
                  {plugin.enabled && plugin.activeProviders.length === 0 && (
                    <span className="settings-plugins__hint">
                      Host starts on the first import.
                    </span>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
