export const PROVIDER_DISABLED_MESSAGE =
  "This store's provider plugin is disabled. Enable it under Settings → Plugins.";

// The main process reports one state with two keys: runStoreProviderAction
// returns "plugin/disabled" and the launch/import gates use
// "plugin/provider-disabled". Both mean the same thing to the UI.
export const isProviderDisabled = (error: unknown) =>
  /plugin\/(?:provider-)?disabled/.test(
    error instanceof Error ? error.message : String(error)
  );
