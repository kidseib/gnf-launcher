import { useContext, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@renderer/components";
import { settingsContext } from "@renderer/context";
import { useInstalledPlugins } from "@renderer/hooks";
import {
  getShopIntegrationOwnership,
  listPluginIntegrationProviders,
  type PluginIntegrationProvider,
  type ShopIntegrationOwnership,
} from "@shared";
import type { GameShop } from "@types";
import { Puzzle } from "lucide-react";
import { SettingsDebrid } from "./settings-debrid";
import { SettingsRetroAchievements } from "./settings-retroachievements";
import { SettingsSteam } from "./settings-steam";
import { SettingsEpic } from "./settings-epic";
import { SettingsItch } from "./settings-itch";
import { SettingsRecompLauncher } from "./settings-recomplauncher";
import { SettingsIntegrationCard } from "./settings-integration-card";

/** Stores that already have an upstream card on this page. */
const NATIVE_INTEGRATION_SHOPS = new Set<GameShop>(["steam", "epic", "itch"]);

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
  title,
  ownerName,
  onOpenPlugins,
}: Readonly<{
  title: string;
  ownerName: string;
  onOpenPlugins: () => void;
}>) {
  return (
    <SettingsIntegrationCard
      title={title}
      logo={<Puzzle size={20} />}
      status="Plugin disabled"
      statusTone="warning"
      actions={
        <Button type="button" theme="outline" onClick={onOpenPlugins}>
          Open Plugins
        </Button>
      }
    >
      <p>
        {ownerName} is installed but disabled. Enable it under Settings →
        Plugins to import, launch and install again.
      </p>
      <small className="settings-integration-card__meta">
        Play and install stay unavailable until the plugin is enabled. Your
        library, favourites, collections, artwork, hidden games and playtime are
        kept while it is disabled.
      </small>
    </SettingsIntegrationCard>
  );
}

export function SettingsContextIntegrations() {
  const { t } = useTranslation("settings");
  const { setCurrentCategoryId } = useContext(settingsContext);
  const { plugins, loaded } = useInstalledPlugins();

  const providers = useMemo(
    () => listPluginIntegrationProviders(plugins),
    [plugins]
  );
  const providerCards = useMemo(
    () =>
      providers.filter(
        (provider) => !NATIVE_INTEGRATION_SHOPS.has(provider.shop)
      ),
    [providers]
  );

  const openPlugins = () => setCurrentCategoryId("plugins");
  const itchPluginActive =
    getShopIntegrationOwnership(plugins, "itch") === "plugin";

  const ownershipFor = (shop: GameShop): ShopIntegrationOwnership =>
    getShopIntegrationOwnership(plugins, shop);

  const nativeCard = (shop: GameShop, title: string, card: ReactNode) => {
    if (ownershipFor(shop) !== "plugin-disabled") return card;

    const owner = plugins.find(
      (plugin) =>
        !plugin.enabled &&
        (plugin.manifest.providers ?? []).some(
          (provider) => provider.shop === shop
        )
    );

    return (
      <DisabledPluginIntegration
        title={title}
        ownerName={owner?.manifest.name ?? "The provider plugin"}
        onOpenPlugins={openPlugins}
      />
    );
  };

  return (
    <div className="settings-context-panel">
      <div className="settings-context-panel__group">
        {loaded ? (
          <>
            {nativeCard("steam", "Steam", <SettingsSteam />)}
            {nativeCard("epic", "Epic Games", <SettingsEpic />)}
            {nativeCard(
              "itch",
              "itch.io",
              <SettingsItch pluginActive={itchPluginActive} />
            )}
            <SettingsRecompLauncher />
            <SettingsRetroAchievements />
          </>
        ) : (
          <p>Loading integrations…</p>
        )}
      </div>

      {providerCards.length > 0 && (
        <>
          <hr className="settings-context-panel__divider" />
          <div className="settings-context-panel__group">
            <h3>Plugin providers</h3>
            <p>
              Stores provided by the plugins you installed. A provider only runs
              while its plugin is enabled; manage it under Plugins.
            </p>
            {providerCards.map((provider) => (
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
                <p>{providerDetail(provider)}</p>
                <small className="settings-integration-card__meta">
                  {provider.pluginName} {provider.pluginVersion}
                </small>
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
