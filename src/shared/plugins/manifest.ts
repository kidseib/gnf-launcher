import type { GameShop } from "../../types/game.types.js";
import {
  PLUGIN_PROVIDER_ACTIONS,
  PLUGIN_SAVE_BACKENDS,
  PLUGIN_SAVE_HOOKS,
  supportsPluginSdk,
  type PluginManifest,
  type PluginPermission,
  type PluginProviderAction,
  type PluginProviderJobAction,
  type PluginProviderManifest,
  type PluginSaveBackend,
  type PluginSaveHook,
  type PluginSaveProviderManifest,
  type PluginSettingDefinition,
  type PluginSettingOption,
} from "./types.js";
import {
  PLUGIN_SETTING_KEY_PATTERN,
  isValidPluginSettingValue,
} from "./settings.js";

export const PLUGIN_ID_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/;
export const PLUGIN_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
export const PLUGIN_ENTRY_PATTERN = /^[A-Za-z0-9._/-]+\.(?:js|cjs)$/;

const SHOPS: readonly GameShop[] = [
  "steam",
  "epic",
  "itch",
  "custom",
  "launchbox",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalString = (
  value: unknown,
  field: string,
  maxLength: number
): string | undefined => {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > maxLength
  ) {
    throw new Error(`plugin/manifest-invalid:${field}`);
  }
  return value;
};

export const isPluginPermission = (
  value: unknown
): value is PluginPermission => {
  if (typeof value !== "string") return false;
  if (value === "library:read" || value === "credentials:own") return true;
  if (value === "ui:settings-panel") return true;
  if (value === "background:refresh") return true;
  if (value === "saves:manage" || value === "saves:hooks") return true;
  if (
    value === "integration:itch" ||
    value === "integration:recomplauncher" ||
    value === "integration:gog"
  )
    return true;
  if (value.startsWith("provider:")) {
    const [action, shop, ...extra] = value.split(":").slice(1);
    return (
      extra.length === 0 &&
      PLUGIN_PROVIDER_ACTIONS.includes(action as PluginProviderAction) &&
      SHOPS.includes(shop as GameShop)
    );
  }
  if (value.startsWith("library:import:")) {
    return SHOPS.includes(value.slice("library:import:".length) as GameShop);
  }
  if (value.startsWith("network:https:")) {
    const host = value.slice("network:https:".length);
    return (
      host.length > 0 &&
      host.length <= 253 &&
      !host.includes("/") &&
      !host.includes("\\") &&
      !host.includes("*") &&
      !host.includes(" ")
    );
  }
  return false;
};

const validateSettingOptions = (
  value: unknown,
  settingKey: string
): PluginSettingOption[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new Error(`plugin/manifest-invalid:setting-options:${settingKey}`);
  }
  const options = value.map((option) => {
    if (
      !isRecord(option) ||
      Object.keys(option).some((key) => key !== "value" && key !== "label") ||
      typeof option.value !== "string" ||
      option.value.length === 0 ||
      option.value.length > 200 ||
      typeof option.label !== "string" ||
      option.label.length === 0 ||
      option.label.length > 200
    ) {
      throw new Error(`plugin/manifest-invalid:setting-options:${settingKey}`);
    }
    return { value: option.value, label: option.label };
  });
  if (new Set(options.map((option) => option.value)).size !== options.length) {
    throw new Error(`plugin/manifest-invalid:setting-options:${settingKey}`);
  }
  return options;
};

const validateSetting = (value: unknown): PluginSettingDefinition => {
  if (!isRecord(value)) throw new Error("plugin/manifest-invalid:settings");
  const allowedKeys = [
    "key",
    "label",
    "description",
    "type",
    "default",
    "options",
  ];
  if (Object.keys(value).some((key) => !allowedKeys.includes(key))) {
    throw new Error("plugin/manifest-invalid:setting-field");
  }
  if (
    typeof value.key !== "string" ||
    !PLUGIN_SETTING_KEY_PATTERN.test(value.key)
  ) {
    throw new Error("plugin/manifest-invalid:setting-key");
  }
  if (
    typeof value.label !== "string" ||
    value.label.trim().length === 0 ||
    value.label.length > 120
  ) {
    throw new Error(`plugin/manifest-invalid:setting-label:${value.key}`);
  }
  if (!["text", "boolean", "select"].includes(value.type as string)) {
    throw new Error(`plugin/manifest-invalid:setting-type:${value.key}`);
  }

  const setting: PluginSettingDefinition = {
    key: value.key,
    label: value.label.trim(),
    type: value.type as PluginSettingDefinition["type"],
  };
  if (value.description !== undefined) {
    if (
      typeof value.description !== "string" ||
      value.description.length === 0 ||
      value.description.length > 500
    ) {
      throw new Error(
        `plugin/manifest-invalid:setting-description:${value.key}`
      );
    }
    setting.description = value.description;
  }
  if (setting.type === "select") {
    setting.options = validateSettingOptions(value.options, setting.key);
  } else if (value.options !== undefined) {
    throw new Error(`plugin/manifest-invalid:setting-options:${setting.key}`);
  }
  if (value.default !== undefined) {
    if (!isValidPluginSettingValue(setting, value.default)) {
      throw new Error(`plugin/manifest-invalid:setting-default:${setting.key}`);
    }
    setting.default = value.default;
  } else if (setting.type === "select") {
    setting.default = setting.options![0]!.value;
  }
  return setting;
};

const validateProvider = (
  value: unknown,
  pluginId: string,
  sdkVersion: number
): PluginProviderManifest => {
  if (!isRecord(value)) throw new Error("plugin/manifest-invalid:providers");
  if (typeof value.id !== "string" || !PLUGIN_ID_PATTERN.test(value.id)) {
    throw new Error("plugin/manifest-invalid:provider-id");
  }
  if (typeof value.name !== "string" || value.name.trim().length === 0) {
    throw new Error("plugin/manifest-invalid:provider-name");
  }
  if (
    typeof value.shop !== "string" ||
    !SHOPS.includes(value.shop as GameShop)
  ) {
    throw new Error("plugin/manifest-invalid:provider-shop");
  }
  if (!pluginId.startsWith("org.") && !pluginId.startsWith("gg.")) {
    // Reverse-DNS only; this also keeps ids usable as folder names.
    throw new Error("plugin/manifest-invalid:id");
  }

  const allowedProviderKeys = [
    "id",
    "name",
    "shop",
    "actions",
    "refreshIntervalMinutes",
    "catalogue",
    "credential",
    "supportsPause",
    "jobs",
    "legacyObjectIdPrefix",
  ];
  if (Object.keys(value).some((key) => !allowedProviderKeys.includes(key))) {
    throw new Error("plugin/manifest-invalid:provider-field");
  }

  if (value.catalogue !== undefined && value.catalogue !== true) {
    throw new Error("plugin/manifest-invalid:provider-catalogue");
  }
  let credential: PluginProviderManifest["credential"];
  if (value.credential !== undefined) {
    const raw = value.credential;
    if (
      !isRecord(raw) ||
      Object.keys(raw).some((key) => !["key", "label", "help"].includes(key)) ||
      typeof raw.key !== "string" ||
      !PLUGIN_SETTING_KEY_PATTERN.test(raw.key) ||
      typeof raw.label !== "string" ||
      !raw.label.trim() ||
      raw.label.length > 120
    ) {
      throw new Error("plugin/manifest-invalid:provider-credential");
    }
    credential = {
      key: raw.key,
      label: raw.label.trim(),
      help: optionalString(raw.help, "provider-credential-help", 400),
    };
  }

  let supportsPause: boolean | undefined;
  if (value.supportsPause !== undefined) {
    if (typeof value.supportsPause !== "boolean") {
      throw new Error("plugin/manifest-invalid:provider-supports-pause");
    }
    supportsPause = value.supportsPause;
  }

  let actions: PluginProviderAction[] | undefined;
  if (value.actions !== undefined) {
    if (!Array.isArray(value.actions) || value.actions.length === 0) {
      throw new Error("plugin/manifest-invalid:provider-actions");
    }
    const seen = new Set<string>();
    actions = value.actions.map((action) => {
      if (
        typeof action !== "string" ||
        !PLUGIN_PROVIDER_ACTIONS.includes(action as PluginProviderAction) ||
        seen.has(action)
      ) {
        throw new Error("plugin/manifest-invalid:provider-actions");
      }
      seen.add(action);
      return action as PluginProviderAction;
    });
  }

  let jobs: PluginProviderJobAction[] | undefined;
  if (value.jobs !== undefined) {
    if (sdkVersion < 3) {
      throw new Error("plugin/manifest-invalid:provider-jobs-sdk");
    }
    if (!Array.isArray(value.jobs) || value.jobs.length === 0) {
      throw new Error("plugin/manifest-invalid:provider-jobs");
    }
    const seen = new Set<string>();
    jobs = value.jobs.map((job) => {
      if (
        typeof job !== "string" ||
        (job !== "install" && job !== "update" && job !== "uninstall") ||
        seen.has(job) ||
        !actions?.includes(job as PluginProviderAction)
      ) {
        throw new Error("plugin/manifest-invalid:provider-jobs");
      }
      seen.add(job);
      return job as PluginProviderJobAction;
    });
  }

  let legacyObjectIdPrefix: string | undefined;
  if (value.legacyObjectIdPrefix !== undefined) {
    if (
      sdkVersion < 3 ||
      value.shop !== "custom" ||
      typeof value.legacyObjectIdPrefix !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(value.legacyObjectIdPrefix)
    ) {
      throw new Error("plugin/manifest-invalid:provider-legacy-prefix");
    }
    legacyObjectIdPrefix = value.legacyObjectIdPrefix;
  }

  let refreshIntervalMinutes: number | undefined;
  if (value.refreshIntervalMinutes !== undefined) {
    if (
      typeof value.refreshIntervalMinutes !== "number" ||
      !Number.isSafeInteger(value.refreshIntervalMinutes) ||
      value.refreshIntervalMinutes < 15 ||
      value.refreshIntervalMinutes > 10_080
    ) {
      throw new Error("plugin/manifest-invalid:provider-refresh-interval");
    }
    refreshIntervalMinutes = value.refreshIntervalMinutes;
  }

  return {
    id: value.id,
    name: value.name.trim(),
    shop: value.shop as GameShop,
    ...(value.catalogue ? { catalogue: true } : {}),
    ...(credential ? { credential } : {}),
    ...(actions ? { actions } : {}),
    ...(jobs ? { jobs } : {}),
    ...(refreshIntervalMinutes ? { refreshIntervalMinutes } : {}),
    ...(supportsPause === true ? { supportsPause: true } : {}),
    ...(legacyObjectIdPrefix ? { legacyObjectIdPrefix } : {}),
  };
};

const validateSaveProvider = (
  value: unknown,
  sdkVersion: number
): PluginSaveProviderManifest => {
  if (!isRecord(value))
    throw new Error("plugin/manifest-invalid:save-provider");
  if (sdkVersion < 4) {
    throw new Error("plugin/manifest-invalid:save-provider-sdk");
  }
  const allowedKeys = ["id", "name", "backend", "hooks", "perGameSettings"];
  if (Object.keys(value).some((key) => !allowedKeys.includes(key))) {
    throw new Error("plugin/manifest-invalid:save-provider-field");
  }
  if (typeof value.id !== "string" || !PLUGIN_ID_PATTERN.test(value.id)) {
    throw new Error("plugin/manifest-invalid:save-provider-id");
  }
  if (typeof value.name !== "string" || value.name.trim().length === 0) {
    throw new Error("plugin/manifest-invalid:save-provider-name");
  }
  if (
    typeof value.backend !== "string" ||
    !PLUGIN_SAVE_BACKENDS.includes(value.backend as PluginSaveBackend)
  ) {
    throw new Error("plugin/manifest-invalid:save-provider-backend");
  }

  let hooks: PluginSaveHook[] | undefined;
  if (value.hooks !== undefined) {
    if (!Array.isArray(value.hooks) || value.hooks.length === 0) {
      throw new Error("plugin/manifest-invalid:save-provider-hooks");
    }
    const seen = new Set<string>();
    hooks = value.hooks.map((hook) => {
      if (
        typeof hook !== "string" ||
        !PLUGIN_SAVE_HOOKS.includes(hook as PluginSaveHook) ||
        seen.has(hook)
      ) {
        throw new Error("plugin/manifest-invalid:save-provider-hooks");
      }
      seen.add(hook);
      return hook as PluginSaveHook;
    });
  }

  let perGameSettings: PluginSettingDefinition[] | undefined;
  if (value.perGameSettings !== undefined) {
    if (!Array.isArray(value.perGameSettings)) {
      throw new Error("plugin/manifest-invalid:save-provider-game-settings");
    }
    perGameSettings = value.perGameSettings.map(validateSetting);
    if (perGameSettings.length > 12) {
      throw new Error("plugin/manifest-invalid:save-provider-game-settings");
    }
    if (
      new Set(perGameSettings.map((setting) => setting.key)).size !==
      perGameSettings.length
    ) {
      throw new Error("plugin/manifest-invalid:save-provider-game-settings");
    }
  }

  return {
    id: value.id,
    name: value.name.trim(),
    backend: value.backend as PluginSaveBackend,
    ...(hooks ? { hooks } : {}),
    ...(perGameSettings ? { perGameSettings } : {}),
  };
};

/**
 * Validates a package manifest. Unknown top-level keys are rejected so a
 * manifest cannot smuggle future capabilities a current host would ignore.
 */
export const parsePluginManifest = (value: unknown): PluginManifest => {
  if (!isRecord(value)) throw new Error("plugin/manifest-invalid:root");

  const allowedKeys = [
    "schemaVersion",
    "id",
    "name",
    "version",
    "sdkVersion",
    "description",
    "author",
    "homepage",
    "entry",
    "permissions",
    "providers",
    "saveProvider",
    "settings",
  ];
  if (Object.keys(value).some((key) => !allowedKeys.includes(key))) {
    throw new Error("plugin/manifest-invalid:unknown-field");
  }

  if (value.schemaVersion !== 1) {
    throw new Error("plugin/manifest-invalid:schema-version");
  }
  if (typeof value.id !== "string" || !PLUGIN_ID_PATTERN.test(value.id)) {
    throw new Error("plugin/manifest-invalid:id");
  }
  if (!value.id.startsWith("org.") && !value.id.startsWith("gg.")) {
    throw new Error("plugin/manifest-invalid:id");
  }
  if (typeof value.name !== "string" || value.name.trim().length === 0) {
    throw new Error("plugin/manifest-invalid:name");
  }
  if (
    typeof value.version !== "string" ||
    !PLUGIN_VERSION_PATTERN.test(value.version)
  ) {
    throw new Error("plugin/manifest-invalid:version");
  }
  // SDK 1 packages remain installable. Provider actions and background
  // refresh were added in SDK 2; the fields below are validated regardless of
  // the declared version so a v1 manifest cannot smuggle them past a v2 host.
  if (!supportsPluginSdk(value.sdkVersion)) {
    throw new Error("plugin/manifest-incompatible-sdk");
  }
  if (
    typeof value.entry !== "string" ||
    !PLUGIN_ENTRY_PATTERN.test(value.entry) ||
    value.entry.startsWith("/") ||
    value.entry.split("/").some((part) => part === ".." || part === ".")
  ) {
    throw new Error("plugin/manifest-invalid:entry");
  }
  if (!Array.isArray(value.permissions)) {
    throw new Error("plugin/manifest-invalid:permissions");
  }
  const permissions = value.permissions.map((permission) => {
    if (!isPluginPermission(permission)) {
      throw new Error("plugin/manifest-invalid:permission");
    }
    return permission;
  });
  if (new Set(permissions).size !== permissions.length) {
    throw new Error("plugin/manifest-invalid:duplicate-permission");
  }

  const providers = Array.isArray(value.providers)
    ? value.providers.map((provider) =>
        validateProvider(
          provider,
          value.id as string,
          value.sdkVersion as number
        )
      )
    : [];
  if (
    new Set(providers.map((provider) => provider.id)).size !== providers.length
  ) {
    throw new Error("plugin/manifest-invalid:duplicate-provider");
  }
  for (const provider of providers) {
    if (
      (provider.catalogue || provider.credential) &&
      (value.sdkVersion < 3 ||
        provider.shop !== "custom" ||
        (provider.credential && !permissions.includes("credentials:own")))
    ) {
      throw new Error("plugin/manifest-invalid:provider-account-capability");
    }
    if (!permissions.includes(`library:import:${provider.shop}`)) {
      throw new Error("plugin/manifest-invalid:provider-permission");
    }
    for (const action of provider.actions ?? []) {
      if (
        !permissions.includes(
          `provider:${action}:${provider.shop}` as PluginPermission
        )
      ) {
        throw new Error("plugin/manifest-invalid:provider-action-permission");
      }
    }
    if (
      provider.refreshIntervalMinutes !== undefined &&
      !permissions.includes("background:refresh")
    ) {
      throw new Error("plugin/manifest-invalid:provider-refresh-permission");
    }
  }

  const saveProvider =
    value.saveProvider === undefined
      ? undefined
      : validateSaveProvider(value.saveProvider, value.sdkVersion as number);
  if (saveProvider) {
    if (!permissions.includes("saves:manage")) {
      throw new Error("plugin/manifest-invalid:save-provider-permission");
    }
    if (
      (saveProvider.hooks?.length ?? 0) > 0 &&
      !permissions.includes("saves:hooks")
    ) {
      throw new Error("plugin/manifest-invalid:save-provider-hooks-permission");
    }
    if (
      (saveProvider.perGameSettings?.length ?? 0) > 0 &&
      !permissions.includes("ui:settings-panel")
    ) {
      throw new Error(
        "plugin/manifest-invalid:save-provider-setting-permission"
      );
    }
  }

  if (value.settings !== undefined && !Array.isArray(value.settings)) {
    throw new Error("plugin/manifest-invalid:settings");
  }
  const settings = Array.isArray(value.settings)
    ? value.settings.map(validateSetting)
    : [];
  if (settings.length > 24) {
    throw new Error("plugin/manifest-invalid:settings");
  }
  if (
    new Set(settings.map((setting) => setting.key)).size !== settings.length
  ) {
    throw new Error("plugin/manifest-invalid:duplicate-setting");
  }
  if (settings.length > 0 && !permissions.includes("ui:settings-panel")) {
    throw new Error("plugin/manifest-invalid:setting-permission");
  }

  return {
    schemaVersion: 1,
    id: value.id,
    name: value.name.trim(),
    version: value.version,
    sdkVersion: value.sdkVersion,
    description: optionalString(value.description, "description", 500),
    author: optionalString(value.author, "author", 120),
    homepage: optionalString(value.homepage, "homepage", 500),
    entry: value.entry,
    permissions,
    ...(providers.length > 0 ? { providers } : {}),
    ...(saveProvider ? { saveProvider } : {}),
    ...(settings.length > 0 ? { settings } : {}),
  };
};

/** Compares `major.minor.patch` and ignores prerelease suffixes. */
export const comparePluginVersions = (left: string, right: string): number => {
  const parse = (version: string) => {
    const core = version.split("-")[0] ?? version;
    return core.split(".").map((part) => Number(part));
  };
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
};
