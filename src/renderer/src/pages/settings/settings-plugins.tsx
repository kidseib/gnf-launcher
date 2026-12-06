import { useCallback, useEffect, useState } from "react";
import {
  AlertIcon,
  DownloadIcon,
  PlugIcon,
  ShieldLockIcon,
  SyncIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from "@primer/octicons-react";
import { matchesExtensionSearch } from "./extension-search";
import { useLibrary, useToast } from "@renderer/hooks";
import { comparePluginVersions } from "@shared";
import type {
  InstalledPlugin,
  PluginRepositoryIndexEntry,
  PluginRepositorySource,
  PluginSettingDefinition,
  PluginSettingValue,
} from "@types";
import "./settings-plugins.scss";

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("plugins-ipc-untrusted")) {
    return "GNF could not verify this window. Close and reopen GNF Launcher, then try again. Nothing was installed or changed.";
  }
  if (message.includes("plugin/unsigned-not-allowed")) {
    return "This package is unsigned. Enable unsigned plugins under Installed only if you trust its source.";
  }
  if (message.includes("plugin/signature-invalid")) {
    return "The package signature is invalid. It was not installed.";
  }
  if (message.includes("plugin/manifest-incompatible-sdk")) {
    return "This plugin needs a newer GNF plugin SDK.";
  }
  if (message.includes("plugin/downgrade-not-allowed")) {
    return "A newer version is already installed. Use rollback instead.";
  }
  if (message.includes("plugin/secure-storage-unavailable")) {
    return "The operating system credential store is unavailable, so this plugin cannot store credentials securely.";
  }
  if (message.includes("plugin/trusted-key-is-private")) {
    return "That is a private key. Paste only the PEM public key; never share the private key.";
  }
  if (message.includes("plugin/trusted-key-not-ed25519")) {
    return "Only Ed25519 public keys can be trusted for plugin packages.";
  }
  if (
    message.includes("plugin/trusted-key-invalid") ||
    message.includes("plugin/trusted-key-id-invalid")
  ) {
    return "Enter a key ID and a PEM-encoded Ed25519 public key.";
  }
  if (message.includes("plugin/publisher-key-revoked")) {
    return "This plugin's publisher key is no longer trusted. Add the key again or remove the plugin.";
  }
  if (message.includes("plugin/publisher-key-missing")) {
    return "This plugin has no publisher binding. Reinstall it from a signed package before enabling it.";
  }
  if (message.includes("plugin/managed-publisher-required")) {
    return "This provider requires a package signed by the GNF Extensions publisher.";
  }
  if (message.includes("plugin/publisher-mismatch")) {
    return "This plugin was signed by a different publisher key. Remove the installed plugin before installing this package.";
  }
  if (message.includes("plugin/publisher-version-cutoff")) {
    return "This package was signed after the publisher key's supported cutoff. Update GNF Launcher before installing it.";
  }
  if (message.includes("plugin/publisher-not-active")) {
    return "This package needs the current GNF publisher key. It cannot be installed with the older key.";
  }
  if (message.includes("plugin/publisher-transition-not-allowed")) {
    return "This package would move the plugin back to an older publisher key. Install a newer package signed by the active key instead.";
  }
  if (message.includes("plugin/publisher-transition-not-newer")) {
    return "A publisher key migration must also move to a newer plugin version.";
  }
  if (message.includes("plugin/repository-publisher-mismatch")) {
    return "The repository lists a different publisher key than the package signature. Nothing was installed.";
  }
  if (message.includes("plugin/repository-approval-stale")) {
    return "This repository changed the plugin after you reviewed it. Nothing was installed; review the new version and try again.";
  }
  if (message.includes("plugin/repository-integrity-mismatch")) {
    return "The downloaded package does not match the repository hash. Nothing was installed.";
  }
  if (message.includes("plugin/repository-signature-required")) {
    return "Repository packages must have a valid signature from a trusted key. Nothing was installed.";
  }
  if (message.includes("plugin/repository-incompatible-hydra")) {
    return "This plugin does not support this GNF version.";
  }
  if (message.includes("plugin/repository-permissions-not-approved")) {
    return "Review and approve the permissions requested by this plugin.";
  }
  if (message.includes("plugin/repository-manifest-mismatch")) {
    return "The package does not match the repository index. Nothing was installed.";
  }
  if (message.includes("plugin/repository-https-required")) {
    return "Use an HTTPS repository URL. HTTP is only accepted for localhost development.";
  }
  if (
    message.includes("plugin/repository-unreachable") ||
    message.includes("plugin/repository-fetch-failed")
  ) {
    return "The repository could not be reached or did not return a valid index.";
  }
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

const permissionLabel = (permission: string) => {
  if (permission === "library:read") return "Read your library";
  if (permission === "credentials:own")
    return "Store its own encrypted credentials";
  if (permission === "ui:settings-panel") return "Add settings controls";
  if (permission === "background:refresh")
    return "Refresh its library in the background";
  if (permission === "integration:itch")
    return "Use the official itch.io Butler connection";
  if (permission === "integration:recomplauncher")
    return "Read installed games from the RecompLauncher data folder";
  if (permission.startsWith("library:import:")) {
    return `Import ${permission.slice("library:import:".length)} games`;
  }
  if (permission.startsWith("provider:")) {
    const [action, shop] = permission.split(":").slice(1);
    const verb =
      action === "launch"
        ? "Launch"
        : action === "install"
          ? "Install or repair"
          : "Uninstall";
    return `${verb} ${shop} games`;
  }
  if (permission.startsWith("network:https:")) {
    return `Network: ${permission.slice("network:https:".length)}`;
  }
  return permission;
};

const formatRefresh = (value: string | null) => {
  if (!value) return "not yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "not yet" : date.toLocaleString();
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
  const [search, setSearch] = useState("");
  // Searching narrows both views, so "save", "backup" and "sync" find the
  // extension the user wants without knowing what it is called.
  const matchesSearch = useCallback(
    (fields: Parameters<typeof matchesExtensionSearch>[1]) =>
      matchesExtensionSearch(search, fields),
    [search]
  );
  const [view, setView] = useState<"browse" | "installed">("browse");
  const [allowUnsigned, setAllowUnsigned] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [busyPluginId, setBusyPluginId] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repositories, setRepositories] = useState<PluginRepositorySource[]>(
    []
  );
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [repositoryBusy, setRepositoryBusy] = useState(false);
  const [pendingCatalogInstall, setPendingCatalogInstall] = useState<{
    source: PluginRepositorySource;
    entry: PluginRepositoryIndexEntry;
  } | null>(null);
  const [permissionsApproved, setPermissionsApproved] = useState(false);
  const [catalogInstalling, setCatalogInstalling] = useState(false);
  const [trustedKeys, setTrustedKeys] = useState<string[]>([]);
  const [trustedKeyId, setTrustedKeyId] = useState("");
  const [trustedPublicKey, setTrustedPublicKey] = useState("");
  const [trustedKeyBusy, setTrustedKeyBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [installed, unsignedSetting, repositorySources, publisherKeys] =
        await Promise.all([
          window.electron.getPlugins(),
          window.electron.getPluginUnsignedSetting(),
          window.electron.getPluginRepositories(),
          window.electron.getTrustedPluginKeys(),
        ]);
      setPlugins(installed);
      setAllowUnsigned(unsignedSetting);
      setRepositories(repositorySources);
      setTrustedKeys(publisherKeys);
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
        setView("installed");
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

  const addRepository = async () => {
    const url = repositoryUrl.trim();
    if (!url) return;
    setRepositoryBusy(true);
    setError(null);
    try {
      setRepositories(await window.electron.addPluginRepository(url));
      setRepositoryUrl("");
    } catch (addError) {
      setError(describeError(addError));
    } finally {
      setRepositoryBusy(false);
    }
  };

  const addTrustedKey = async () => {
    setTrustedKeyBusy(true);
    setError(null);
    try {
      setTrustedKeys(
        await window.electron.addTrustedPluginKey(
          trustedKeyId.trim(),
          trustedPublicKey
        )
      );
      setTrustedKeyId("");
      setTrustedPublicKey("");
    } catch (keyError) {
      setError(describeError(keyError));
    } finally {
      setTrustedKeyBusy(false);
    }
  };

  const removeTrustedKey = async (keyId: string) => {
    setTrustedKeyBusy(true);
    setError(null);
    try {
      setTrustedKeys(await window.electron.removeTrustedPluginKey(keyId));
      // Revoking a key disables every installed package it signed. Refresh the
      // cards so the change is visible immediately.
      await load();
    } catch (keyError) {
      setError(describeError(keyError));
    } finally {
      setTrustedKeyBusy(false);
    }
  };

  const refreshRepositories = async () => {
    setRepositoryBusy(true);
    setError(null);
    try {
      setRepositories(await window.electron.refreshPluginRepositories());
    } catch (refreshError) {
      setError(describeError(refreshError));
    } finally {
      setRepositoryBusy(false);
    }
  };

  const removeRepository = async (url: string) => {
    setRepositoryBusy(true);
    setError(null);
    try {
      setRepositories(await window.electron.removePluginRepository(url));
      setPendingCatalogInstall(null);
    } catch (removeError) {
      setError(describeError(removeError));
    } finally {
      setRepositoryBusy(false);
    }
  };

  const beginCatalogInstall = (
    source: PluginRepositorySource,
    entry: PluginRepositoryIndexEntry
  ) => {
    setPendingCatalogInstall({ source, entry });
    setPermissionsApproved(false);
  };

  const installFromRepository = async () => {
    if (!pendingCatalogInstall || !permissionsApproved) return;
    const { source, entry } = pendingCatalogInstall;
    setCatalogInstalling(true);
    setError(null);
    try {
      const installed = await window.electron.installPluginFromRepository(
        source.url,
        entry.id,
        entry.permissions,
        entry.version,
        entry.sha256
      );
      showSuccessToast(
        `${installed.manifest.name} ${installed.manifest.version} installed`
      );
      setPendingCatalogInstall(null);
      setPermissionsApproved(false);
      await load();
    } catch (installError) {
      const message = describeError(installError);
      setError(message);
      showErrorToast(message);
    } finally {
      setCatalogInstalling(false);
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

  const installedById = new Map(
    plugins.map((plugin) => [plugin.manifest.id, plugin])
  );

  return (
    <div className="settings-plugins">
      <section className="settings-plugins__intro">
        <div>
          <h3>Build your launcher</h3>
          <p>Add providers, tools and workflows to your game library.</p>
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

      <div className="settings-plugins__search">
        <input
          type="search"
          value={search}
          placeholder="Search extensions by name or purpose, e.g. save, backup, sync"
          aria-label="Search extensions"
          onChange={(event) => setSearch(event.target.value)}
        />
        {search.trim().length > 0 && (
          <button
            type="button"
            className="settings-plugins__icon-button"
            title="Clear search"
            onClick={() => setSearch("")}
          >
            <XIcon size={14} />
          </button>
        )}
      </div>

      <div
        className="settings-plugins__views"
        role="group"
        aria-label="Extension views"
      >
        <button
          type="button"
          aria-pressed={view === "browse"}
          onClick={() => setView("browse")}
        >
          Browse
        </button>
        <button
          type="button"
          aria-pressed={view === "installed"}
          onClick={() => setView("installed")}
        >
          Installed{isLoading ? "" : ` (${plugins.length})`}
        </button>
      </div>

      <section
        className="settings-plugins__repositories"
        hidden={view !== "browse"}
      >
        <header className="settings-plugins__repository-header">
          <div>
            <h4>Trusted repositories</h4>
            <p>
              HTTPS indexes maintained by plugin publishers. Refresh is
              explicit; GNF does not poll repositories in the background.
            </p>
          </div>
          <button
            type="button"
            className="settings-plugins__button settings-plugins__button--secondary"
            disabled={repositoryBusy}
            onClick={() => void refreshRepositories()}
          >
            <SyncIcon size={16} />
            {repositoryBusy ? "Refreshing…" : "Refresh"}
          </button>
        </header>

        <div className="settings-plugins__repository-add">
          <input
            type="url"
            value={repositoryUrl}
            placeholder="https://example.org/extensions/index.json"
            aria-label="Plugin repository URL"
            disabled={repositoryBusy}
            onChange={(event) => setRepositoryUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void addRepository();
            }}
          />
          <button
            type="button"
            className="settings-plugins__button"
            disabled={repositoryBusy || repositoryUrl.trim().length === 0}
            onClick={() => void addRepository()}
          >
            Add repository
          </button>
        </div>

        <details className="settings-plugins__trusted-keys">
          <summary>Trusted publisher keys ({trustedKeys.length})</summary>
          <p>
            Repository packages must be signed by a key you trust. Add the
            public key a publisher gives you; private keys never belong here.
          </p>
          {trustedKeys.length > 0 && (
            <ul>
              {trustedKeys.map((keyId) => (
                <li key={keyId}>
                  <code>{keyId}</code>
                  <button
                    type="button"
                    className="settings-plugins__icon-button"
                    title="Remove trusted key"
                    disabled={trustedKeyBusy}
                    onClick={() => void removeTrustedKey(keyId)}
                  >
                    <TrashIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="settings-plugins__trusted-key-form">
            <input
              type="text"
              value={trustedKeyId}
              placeholder="org.example.key"
              aria-label="Publisher key ID"
              disabled={trustedKeyBusy}
              onChange={(event) => setTrustedKeyId(event.target.value)}
            />
            <textarea
              value={trustedPublicKey}
              rows={4}
              placeholder="-----BEGIN PUBLIC KEY-----\n..."
              aria-label="Publisher Ed25519 public key"
              disabled={trustedKeyBusy}
              onChange={(event) => setTrustedPublicKey(event.target.value)}
            />
            <button
              type="button"
              className="settings-plugins__button settings-plugins__button--secondary"
              disabled={
                trustedKeyBusy ||
                trustedKeyId.trim().length === 0 ||
                trustedPublicKey.trim().length === 0
              }
              onClick={() => void addTrustedKey()}
            >
              Add trusted key
            </button>
          </div>
        </details>

        {error ? null : repositories.length === 0 ? (
          <p className="settings-plugins__repository-empty">
            No repositories configured. Add a trusted HTTPS index to discover
            signed plugins.
          </p>
        ) : (
          <div className="settings-plugins__repository-list">
            {repositories.map((source) => (
              <div key={source.url} className="settings-plugins__repository">
                <header className="settings-plugins__repository-title">
                  <div>
                    <strong>{source.index?.name ?? "Repository"}</strong>
                    <small>{source.url}</small>
                  </div>
                  <button
                    type="button"
                    className="settings-plugins__icon-button"
                    title="Remove repository"
                    disabled={repositoryBusy}
                    onClick={() => void removeRepository(source.url)}
                  >
                    <TrashIcon size={16} />
                  </button>
                </header>

                {source.error && (
                  <p className="settings-plugins__plugin-error">
                    <AlertIcon size={14} />
                    {describeError(source.error)}
                  </p>
                )}

                {source.index && source.index.plugins.length === 0 && (
                  <p className="settings-plugins__repository-empty">
                    This repository lists no plugins.
                  </p>
                )}
                {source.index &&
                  source.index.plugins.length > 0 &&
                  !source.index.plugins.some((entry) =>
                    matchesSearch(entry)
                  ) && (
                    <p className="settings-plugins__repository-empty">
                      Nothing in this repository matches “{search.trim()}”.
                    </p>
                  )}

                {source.index?.plugins
                  .filter((entry) => matchesSearch(entry))
                  .map((entry) => {
                    const installed = installedById.get(entry.id);
                    const isPending =
                      pendingCatalogInstall?.entry.id === entry.id &&
                      pendingCatalogInstall.source.url === source.url;
                    // A bundled plugin can be newer than the published index
                    // entry; offering that as an "update" only produced a
                    // downgrade error, so say what is actually true.
                    const versionOrder = installed
                      ? comparePluginVersions(
                          entry.version,
                          installed.manifest.version
                        )
                      : 1;
                    const isDowngrade = versionOrder < 0;
                    const versionLabel = !installed
                      ? "Install"
                      : isDowngrade
                        ? `Bundled ${installed.manifest.version} is newer`
                        : versionOrder === 0
                          ? "Reinstall"
                          : `Update from ${installed.manifest.version}`;
                    return (
                      <article
                        key={`${source.url}:${entry.id}`}
                        className="settings-plugins__catalog-entry"
                      >
                        <header className="settings-plugins__catalog-title">
                          <div>
                            <strong>{entry.name}</strong>
                            <span>v{entry.version}</span>
                            {installed && (
                              <span className="settings-plugins__catalog-installed">
                                installed {installed.manifest.version}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            className="settings-plugins__button"
                            disabled={catalogInstalling || isDowngrade}
                            title={
                              isDowngrade
                                ? `The version bundled with this build is newer than the published index entry. Roll back from the installed plugin list if you need an older build.`
                                : undefined
                            }
                            onClick={() => beginCatalogInstall(source, entry)}
                          >
                            {versionLabel}
                          </button>
                        </header>

                        {entry.description && <p>{entry.description}</p>}

                        <div className="settings-plugins__permissions">
                          {entry.permissions.length === 0 ? (
                            <span>No permissions requested</span>
                          ) : (
                            entry.permissions.map((permission) => (
                              <span key={permission}>
                                {permissionLabel(permission)}
                              </span>
                            ))
                          )}
                        </div>

                        <small className="settings-plugins__catalog-meta">
                          {entry.minHydraVersion || entry.maxHydraVersion
                            ? `GNF ${entry.minHydraVersion ?? "*"} – ${entry.maxHydraVersion ?? "*"}`
                            : "No GNF version restriction"}
                          {entry.changelog ? ` · ${entry.changelog}` : ""}
                        </small>

                        {isPending && (
                          <div className="settings-plugins__approval">
                            <strong>Approve permissions</strong>
                            <p>
                              {entry.name} will run in a separate plugin process
                              with the permissions listed above. Nothing is
                              written until you approve.
                            </p>
                            <label>
                              <input
                                type="checkbox"
                                checked={permissionsApproved}
                                disabled={catalogInstalling}
                                onChange={(event) =>
                                  setPermissionsApproved(event.target.checked)
                                }
                              />
                              I have reviewed and approve these permissions.
                            </label>
                            <div className="settings-plugins__approval-actions">
                              <button
                                type="button"
                                className="settings-plugins__button"
                                disabled={
                                  !permissionsApproved || catalogInstalling
                                }
                                onClick={() => void installFromRepository()}
                              >
                                {catalogInstalling
                                  ? "Installing…"
                                  : `Approve and ${versionLabel.toLowerCase()}`}
                              </button>
                              <button
                                type="button"
                                className="settings-plugins__button settings-plugins__button--secondary"
                                disabled={catalogInstalling}
                                onClick={() => {
                                  setPendingCatalogInstall(null);
                                  setPermissionsApproved(false);
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
              </div>
            ))}
          </div>
        )}
      </section>

      <label
        className="settings-plugins__unsigned-toggle"
        hidden={view !== "installed"}
      >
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

      {isLoading ? (
        <p className="settings-plugins__empty" hidden={view !== "installed"}>
          Loading plugins…
        </p>
      ) : error ? null : plugins.filter((plugin) =>
          matchesSearch({
            ...plugin.manifest,
            hasSaveProvider: Boolean(plugin.manifest.saveProvider),
          })
        ).length === 0 ? (
        <div className="settings-plugins__empty" hidden={view !== "installed"}>
          <PlugIcon size={24} />
          {search.trim() ? (
            <>
              <strong>No installed extension matches “{search.trim()}”</strong>
              <p>
                Search Browse for the extension, or clear the search to see
                everything installed.
              </p>
            </>
          ) : (
            <>
              <strong>No plugins installed</strong>
              <p>
                Install a signed <code>.gnfplugin</code> package to add a
                provider without replacing GNF. The package format and SDK are
                documented in <code>docs/PLUGINS.md</code>.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="settings-plugins__list" hidden={view !== "installed"}>
          {plugins
            .filter((plugin) =>
              matchesSearch({
                ...plugin.manifest,
                hasSaveProvider: Boolean(plugin.manifest.saveProvider),
              })
            )
            .map((plugin) => {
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
                        {plugin.trust === "unsigned" ? (
                          <AlertIcon size={12} />
                        ) : (
                          <ShieldLockIcon size={12} />
                        )}
                        {plugin.trust === "bundled" ? "built in" : plugin.trust}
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
                      <span key={permission}>
                        {permissionLabel(permission)}
                      </span>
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
                                {provider.actions?.length
                                  ? ` · ${provider.actions.join(", ")} actions`
                                  : ""}
                                {plugin.activeProviders.includes(provider.id)
                                  ? " · running"
                                  : " · idle"}
                              </small>
                              {(() => {
                                const refresh = plugin.backgroundRefresh?.find(
                                  (entry) => entry.providerId === provider.id
                                );
                                if (!refresh) return null;
                                return (
                                  <small>
                                    Auto-refresh every {refresh.intervalMinutes}{" "}
                                    minutes · last{" "}
                                    {formatRefresh(refresh.lastRefreshAt)}
                                    {refresh.nextRefreshAt
                                      ? ` · next ${formatRefresh(refresh.nextRefreshAt)}`
                                      : ""}
                                  </small>
                                );
                              })()}
                              {plugin.backgroundRefresh
                                ?.filter(
                                  (entry) => entry.providerId === provider.id
                                )
                                .map((entry) =>
                                  entry.lastError ? (
                                    <small
                                      key={`${provider.id}-refresh-error`}
                                      className="settings-plugins__plugin-error"
                                    >
                                      Refresh failed: {entry.lastError}
                                    </small>
                                  ) : null
                                )}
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
      {error && (
        <div className="settings-plugins__error" role="alert">
          <AlertIcon size={16} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
