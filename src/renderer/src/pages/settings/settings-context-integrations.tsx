import { useContext, useEffect, useMemo, useState } from "react";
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
import { RecompLauncherAppSection } from "./recomplauncher-app-section";
import { GogAccountSection } from "./gog-account-section";
import { ItchAccountSection } from "./itch-account-section";
import { PluginCatalogueControls } from "./plugin-catalogue-controls";
import { SettingsIntegrationCard } from "./settings-integration-card";

const providerStatusTone = (
  provider: PluginIntegrationProvider,
  needsKey: boolean
): "success" | "warning" | "neutral" => {
  if (!provider.enabled || needsKey) return "warning";
  return provider.active ? "success" : "neutral";
};

const providerStatus = (
  provider: PluginIntegrationProvider,
  needsKey: boolean
) => {
  if (!provider.enabled) return "Plugin disabled";
  if (needsKey) return "Needs an API key";
  if (provider.active) return "Active";
  // A provider that never reaches the host must not sit on a spinner-text row
  // forever, so the card says what to do about it.
  return "Plugin host has not loaded this provider — open Plugins and reload it";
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

  // A provider that declares a key is not usable until one is saved. Showing
  // that here stops the card from reading "Active" before setup is done.
  const withCredentials = useMemo(
    () => providers.filter((provider) => provider.credential),
    [providers]
  );
  const credentialKey = withCredentials
    .map((provider) => `${provider.pluginId}:${provider.providerId}`)
    .join("|");
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    const readers = credentialKey
      ? credentialKey.split("|").map(async (key) => {
          const [pluginId, providerId] = key.split(":") as [string, string];
          const saved = await window.electron
            .hasPluginProviderCredential(pluginId, providerId)
            .catch(() => false);
          return [key, saved] as const;
        })
      : [];
    void Promise.all(readers).then((entries) => {
      if (!cancelled) setSavedKeys(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [credentialKey]);

  return (
    <div className="settings-context-panel">
      <div className="settings-context-panel__group">
        <SettingsSteam />
        <SettingsEpic />
        <SettingsRetroAchievements />
        <RecompLauncherAppSection />
        <GogAccountSection />
        <ItchAccountSection />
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
                status={providerStatus(
                  provider,
                  Boolean(provider.credential) &&
                    savedKeys[`${provider.pluginId}:${provider.providerId}`] ===
                      false
                )}
                statusTone={providerStatusTone(
                  provider,
                  Boolean(provider.credential) &&
                    savedKeys[`${provider.pluginId}:${provider.providerId}`] ===
                      false
                )}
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
