import { useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components";
import { settingsContext } from "@renderer/context";
import {
  getShopIntegrationOwnership,
  listPluginIntegrationProviders,
  type PluginIntegrationProvider,
} from "@shared";
import type { InstalledPlugin } from "@types";
import { Puzzle } from "lucide-react";
import { SettingsDebrid } from "./settings-debrid";
import { SettingsRetroAchievements } from "./settings-retroachievements";
import { SettingsSteam } from "./settings-steam";
import { SettingsEpic } from "./settings-epic";
import { SettingsItch } from "./settings-itch";
import { SettingsRecompLauncher } from "./settings-recomplauncher";
import { SettingsIntegrationCard } from "./settings-integration-card";

const loadInstalledPlugins = async (): Promise<InstalledPlugin[]> => {
  try {
    return await window.electron.getPlugins();
  } catch {
    return [];
  }
};

const providerStatusTone = (
  provider: PluginIntegrationProvider
): "success" | "warning" | "neutral" => {
  if (!provider.enabled) return "warning";
  return provider.active ? "success" : "neutral";
};

const providerStatus = (provider: PluginIntegrationProvider) => {
  if (!provider.enabled) return "Plugin disabled";
  return provider.active ? "Active" : "Waiting for plugin host";
};

const providerDetail = (provider: PluginIntegrationProvider) => {
  const details = [`Shop: ${provider.shop}`];

  if (provider.actions.length) {
    details.push(`Actions: ${provider.actions.join(", ")}`);
  }
  if (provider.refreshIntervalMinutes) {
    details.push(
      `Background refresh every ${provider.refreshIntervalMinutes} min`
    );
  }

  return details.join(" · ");
};

function DisabledPluginIntegration({
  ownerName,
  onOpenPlugins,
}: Readonly<{ ownerName: string; onOpenPlugins: () => void }>) {
  return (
    <SettingsIntegrationCard
      title="itch.io"
      logo={<Puzzle size={20} />}
      status="Plugin disabled"
      statusTone="warning"
      actions={
        <Button type="button" theme="outline" onClick={onOpenPlugins}>
          Open Plugins
        </Button>
      }
    >
      <div className="settings-integration-card__content-copy">
        <p>
          {ownerName} is installed but disabled, so the itch.io integration is
          off. Enable the plugin to import, launch and install again from the
          Integrations page.
        </p>
        <small className="settings-integration-card__meta">
          Your library, favourites, collections, artwork, hidden games and
          playtime are kept while it is disabled.
        </small>
      </div>
    </SettingsIntegrationCard>
  );
}

export function SettingsContextIntegrations() {
  const { t } = useTranslation("settings");
  const { setCurrentCategoryId } = useContext(settingsContext);
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);

  useEffect(() => {
    let cancelled = false;

    const refresh = () => {
      void loadInstalledPlugins().then((installed) => {
        if (!cancelled) setPlugins(installed);
      });
    };

    refresh();
    const unsubscribe = window.electron.onPluginsUpdated(refresh);

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const providers = useMemo(
    () => listPluginIntegrationProviders(plugins),
    [plugins]
  );
  const itchOwnership = getShopIntegrationOwnership(plugins, "itch");
  const itchDisabledOwner = plugins.find(
    (plugin) =>
      !plugin.enabled &&
      (plugin.manifest.providers ?? []).some(
        (provider) => provider.shop === "itch"
      )
  );
  const openPlugins = () => setCurrentCategoryId("plugins");

  return (
    <div className="settings-context-panel">
      <div className="settings-context-panel__group">
        <SettingsSteam />
        <SettingsEpic />
        {itchOwnership === "plugin-disabled" ? (
          <DisabledPluginIntegration
            ownerName={itchDisabledOwner?.manifest.name ?? "The itch.io plugin"}
            onOpenPlugins={openPlugins}
          />
        ) : (
          <SettingsItch />
        )}
        <SettingsRecompLauncher />
        <SettingsRetroAchievements />
      </div>

      {providers.length > 0 && (
        <>
          <hr className="settings-context-panel__divider" />
          <div className="settings-context-panel__group">
            <h3>Plugin providers</h3>
            <p>
              Provided by the plugins you installed. A provider only runs while
              its plugin is enabled; manage it under Plugins.
            </p>
            {providers.map((provider) => (
              <SettingsIntegrationCard
                key={`${provider.pluginId}:${provider.providerId}`}
                title={provider.providerName}
                logo={<Puzzle size={20} />}
                status={providerStatus(provider)}
                statusTone={providerStatusTone(provider)}
                actions={
                  <Button type="button" theme="outline" onClick={openPlugins}>
                    Manage in Plugins
                  </Button>
                }
              >
                <div className="settings-integration-card__content-copy">
                  <p>{providerDetail(provider)}</p>
                  <small className="settings-integration-card__meta">
                    {provider.pluginName} {provider.pluginVersion}
                  </small>
                </div>
              </SettingsIntegrationCard>
            ))}
          </div>
        </>
      )}

      <hr className="settings-context-panel__divider" />

      <div className="settings-context-panel__group">
        <h3>{t("debrid_services")}</h3>
        <SettingsDebrid />
      </div>
    </div>
  );
}
