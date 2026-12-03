/**
 * Stable identity of the bundled itch provider. The plugin package, its
 * manifest and the migration all use these values, so a rename cannot miss a
 * site and silently break credential migration or launch.
 */
export const ITCH_PLUGIN_ID = "org.hydra.itch";
export const ITCH_PROVIDER_ID = "org.hydra.itch.provider";
export const ITCH_CREDENTIAL_KEY = "itch-api-key";
export const ITCH_SHOP = "itch" as const;
export const ITCH_PROVIDER_ACTIONS = [
  "launch",
  "install",
  "uninstall",
] as const;
