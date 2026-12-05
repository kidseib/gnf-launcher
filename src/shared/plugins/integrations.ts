import type { GameShop } from "../../types/game.types.js";

import type {
  InstalledPlugin,
  PluginManifest,
  PluginProviderAction,
  PluginProviderManifest,
  PluginSettingDefinition,
} from "./types.js";

import { ITCH_CREDENTIAL_KEY } from "./itch.js";

/**
 * One provider a plugin declares, in the shape Settings → Integrations renders.
 * `enabled` follows the plugin: a disabled package keeps its declaration so the
 * user can see why the integration stopped, but its controls are not rendered.
 */
export interface PluginIntegrationProvider {
  pluginId: string;
  pluginName: string;
  pluginVersion: string;
  providerId: string;
  providerName: string;
  shop: GameShop;
  actions: PluginProviderAction[];
  refreshIntervalMinutes: number | null;
  enabled: boolean;
  catalogue?: true;
  credential?: PluginProviderManifest["credential"];
  settings?: PluginSettingDefinition[];
  /** Provider is registered by the running host, not only declared. */
  active: boolean;
}

export type ShopIntegrationOwnership =
  /** No installed plugin claims this store; the upstream native path owns it. */
  | "native"
  /** An enabled plugin owns the store: its provider runs the integration. */
  | "plugin"
  /** The only owning plugin is disabled: the integration UI stays off. */
  | "plugin-disabled";

const providerActions = (
  provider: PluginProviderManifest
): PluginProviderAction[] => [...(provider.actions ?? [])];

/**
 * First-party providers that exist as the transport for a dedicated native
 * card (`GogAccountSection`, `ItchAccountSection`). The card owns the store's
 * setup, library and install UI and drives the plugin's jobs, so listing the
 * provider again would show the same integration twice. The package still
 * installs, loads and serves its provider; only its duplicate row is skipped, so
 * third-party providers are never affected.
 */
export const NATIVE_CARD_PLUGIN_IDS: readonly string[] = [
  "gg.gamesnotfound.gog",
  "org.hydra.itch",
  "gg.gamesnotfound.recomplauncher",
];

export const hasNativeIntegrationCard = (pluginId: string) =>
  NATIVE_CARD_PLUGIN_IDS.includes(pluginId);

/**
 * The credential a provider operation must use. The officially signed itch
 * package predates the `credential` manifest field, so its long-standing
 * `integration:itch` bridge exposes the same key to the shared credential UI.
 * This is capability-driven, not a separate native settings panel.
 */
export const getPluginProviderCredential = (
  manifest: PluginManifest,
  provider: PluginProviderManifest
): PluginProviderManifest["credential"] => {
  if (provider.credential) return provider.credential;
  if (
    provider.shop === "itch" &&
    manifest.permissions.includes("integration:itch") &&
    manifest.permissions.includes("credentials:own")
  ) {
    return {
      key: ITCH_CREDENTIAL_KEY,
      label: "itch.io API key",
      help: "Create a key at itch.io/user/settings/api-keys. It is stored in the encrypted plugin vault.",
    };
  }
  return undefined;
};

const refreshInterval = (provider: PluginProviderManifest) => {
  const minutes = provider.refreshIntervalMinutes;
  return typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0
    ? minutes
    : null;
};

const compareProviders = (
  left: PluginIntegrationProvider,
  right: PluginIntegrationProvider
) =>
  left.pluginName.localeCompare(right.pluginName) ||
  left.providerName.localeCompare(right.providerName) ||
  left.providerId.localeCompare(right.providerId);

/**
 * Every provider declared by an installed plugin, enabled or not. Integrations
 * lists them beside the upstream integrations so a plugin-owned store can never
 * be invisible, and a disabled package explains the integration it stopped.
 */
export const listPluginIntegrationProviders = (
  plugins: readonly InstalledPlugin[]
): PluginIntegrationProvider[] =>
  plugins
    .filter((plugin) => !hasNativeIntegrationCard(plugin.manifest.id))
    .flatMap((plugin) =>
      (plugin.manifest.providers ?? []).map((provider) => ({
        pluginId: plugin.manifest.id,
        pluginName: plugin.manifest.name,
        pluginVersion: plugin.manifest.version,
        providerId: provider.id,
        providerName: provider.name,
        shop: provider.shop,
        actions: providerActions(provider),
        refreshIntervalMinutes: refreshInterval(provider),
        enabled: plugin.enabled,
        active: plugin.activeProviders.includes(provider.id),
        ...(provider.catalogue ? { catalogue: provider.catalogue } : {}),
        ...(() => {
          const credential = getPluginProviderCredential(
            plugin.manifest,
            provider
          );
          return credential ? { credential } : {};
        })(),
        ...(plugin.manifest.settings?.length
          ? { settings: plugin.manifest.settings }
          : {}),
      }))
    )
    .sort(compareProviders);

/**
 * Who owns a store right now. An installed plugin claims its declared shops even
 * while disabled, so disabling it stops the integration UI instead of silently
 * falling back to a native path the user just turned off; uninstalling it hands
 * the store back to the upstream integration.
 */
export const getShopIntegrationOwnership = (
  plugins: readonly InstalledPlugin[],
  shop: GameShop
): ShopIntegrationOwnership => {
  const owners = plugins.filter((plugin) =>
    (plugin.manifest.providers ?? []).some((provider) => provider.shop === shop)
  );

  if (owners.length === 0) return "native";
  if (owners.some((plugin) => plugin.enabled)) return "plugin";
  return "plugin-disabled";
};
