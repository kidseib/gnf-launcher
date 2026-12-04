export const PROVIDER_DISABLED_MESSAGE =
  "This store's provider plugin is disabled. Enable it under Settings → Plugins.";

export const isProviderDisabled = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).includes(
    "plugin/provider-disabled"
  );
