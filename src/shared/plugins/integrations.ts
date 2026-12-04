import type { GameShop } from "../../types/game.types.js";

import type {
  InstalledPlugin,
  PluginProviderAction,
  PluginProviderManifest,
} from "./types.js";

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
        ...(provider.credential ? { credential: provider.credential } : {}),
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
