import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components";
import { settingsContext } from "@renderer/context";
import {
  listPluginIntegrationProviders,
  type PluginIntegrationProvider,
} from "@shared";
import { useInstalledPlugins } from "@renderer/hooks";
import { Puzzle } from "lucide-react";
import { SettingsDebrid } from "./settings-debrid";
import { SettingsRetroAchievements } from "./settings-retroachievements";
import { SettingsSteam } from "./settings-steam";
import { SettingsEpic } from "./settings-epic";
import { PluginCatalogueControls } from "./plugin-catalogue-controls";
import { SettingsIntegrationCard } from "./settings-integration-card";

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
  if (provider.settings?.length) {
    details.push(
      `${provider.settings.length} plugin setting${provider.settings.length === 1 ? "" : "s"}`
    );
  }

  return details.join(" · ");
};

export function SettingsContextIntegrations() {
  const { t } = useTranslation("settings");
  const { setCurrentCategoryId } = useContext(settingsContext);
  const { plugins } = useInstalledPlugins();
  const providers = listPluginIntegrationProviders(plugins);
  const openPlugins = () => setCurrentCategoryId("plugins");

  return (
    <div className="settings-context-panel">
      <div className="settings-context-panel__group">
        <SettingsSteam />
        <SettingsEpic />
        <SettingsRetroAchievements />
      </div>

      {providers.length > 0 && (
        <>
          <hr className="settings-context-panel__divider" />
          <div className="settings-context-panel__group">
            <h3>Plugin providers</h3>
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
                  {provider.settings?.length ? (
                    <small className="settings-integration-card__meta">
                      Configure {provider.settings[0]!.label} in Plugins.
                    </small>
                  ) : null}
                  <small className="settings-integration-card__meta">
                    {provider.pluginName} {provider.pluginVersion}
                  </small>
                </div>
                {provider.enabled &&
                  (provider.catalogue ||
                    provider.credential ||
                    provider.actions.length > 0) && (
                    <PluginCatalogueControls provider={provider} />
                  )}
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
