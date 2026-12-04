import { useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components";
import { settingsContext } from "@renderer/context";
import {
  ITCH_PLUGIN_ID,
  RECOMP_PLUGIN_ID,
  ITCH_PROVIDER_ID,
  RECOMP_PROVIDER_ID,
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

function ManagedIntegration({
  title,
  provider,
  onOpenPlugins,
  children,
}: Readonly<{
  title: string;
  provider?: PluginIntegrationProvider;
  onOpenPlugins: () => void;
  children: React.ReactNode;
}>) {
  if (provider?.enabled) return children;

  return (
    <SettingsIntegrationCard
      title={title}
      logo={<Puzzle size={20} aria-hidden />}
      status={provider ? "Plugin disabled" : "Plugin unavailable"}
      statusTone="warning"
      actions={
        <Button type="button" theme="outline" onClick={onOpenPlugins}>
          Open Plugins
        </Button>
      }
    >
      <p>
        {provider ? "Enable" : "Install"} the plugin to import games. Previously
        imported games stay in your library.
      </p>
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
  const itch = providers.find(
    (provider) =>
      provider.pluginId === ITCH_PLUGIN_ID &&
      provider.providerId === ITCH_PROVIDER_ID
  );
  const recomp = providers.find(
    (provider) =>
      provider.pluginId === RECOMP_PLUGIN_ID &&
      provider.providerId === RECOMP_PROVIDER_ID
  );
  const otherProviders = providers.filter(
    (provider) => provider !== itch && provider !== recomp
  );
  const openPlugins = () => setCurrentCategoryId("plugins");

  return (
    <div className="settings-context-panel">
      <div className="settings-context-panel__group">
        <SettingsSteam />
        <SettingsEpic />
        <ManagedIntegration
          title="itch.io"
          provider={itch}
          onOpenPlugins={openPlugins}
        >
          <SettingsItch />
        </ManagedIntegration>
        <ManagedIntegration
          title="RecompLauncher"
          provider={recomp}
          onOpenPlugins={openPlugins}
        >
          <SettingsRecompLauncher />
        </ManagedIntegration>
        <SettingsRetroAchievements />
      </div>

      {otherProviders.length > 0 && (
        <>
          <hr className="settings-context-panel__divider" />
          <div className="settings-context-panel__group">
            <h3>Plugin providers</h3>
            {otherProviders.map((provider) => (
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
