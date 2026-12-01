import type { PluginSettingDefinition, PluginSettingValue } from "./types.js";

export const PLUGIN_SETTING_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

const isSelectValue = (setting: PluginSettingDefinition, value: unknown) =>
  typeof value === "string" &&
  (setting.options ?? []).some((option) => option.value === value);

export const isValidPluginSettingValue = (
  setting: PluginSettingDefinition,
  value: unknown
): value is PluginSettingValue => {
  if (setting.type === "boolean") return typeof value === "boolean";
  if (setting.type === "text") {
    return typeof value === "string" && value.length <= 2_000;
  }
  return isSelectValue(setting, value);
};

const defaultValue = (setting: PluginSettingDefinition): PluginSettingValue => {
  if (
    setting.default !== undefined &&
    isValidPluginSettingValue(setting, setting.default)
  ) {
    return setting.default;
  }
  if (setting.type === "boolean") return false;
  if (setting.type === "select") return setting.options?.[0]?.value ?? "";
  return "";
};

/**
 * Resolves the stored values for a manifest's declarations. Unknown keys and
 * values of the wrong type are discarded instead of reaching a plugin.
 */
export const resolvePluginSettings = (
  definitions: PluginSettingDefinition[],
  stored: unknown
): Record<string, PluginSettingValue> => {
  const source =
    stored && typeof stored === "object" && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)
      : {};
  const values: Record<string, PluginSettingValue> = {};
  for (const setting of definitions) {
    const value = source[setting.key];
    values[setting.key] = isValidPluginSettingValue(setting, value)
      ? value
      : defaultValue(setting);
  }
  return values;
};

/**
 * Validates a complete settings form. Missing keys receive their defaults so
 * the saved file is always a complete, typed snapshot.
 */
export const normalizePluginSettings = (
  definitions: PluginSettingDefinition[],
  input: unknown
): Record<string, PluginSettingValue> => {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("plugin/settings-invalid");
  }
  const source = input as Record<string, unknown>;
  const values: Record<string, PluginSettingValue> = {};
  for (const setting of definitions) {
    if (!(setting.key in source)) {
      values[setting.key] = defaultValue(setting);
      continue;
    }
    const value = source[setting.key];
    if (!isValidPluginSettingValue(setting, value)) {
      throw new Error(`plugin/setting-invalid:${setting.key}`);
    }
    values[setting.key] = value;
  }
  return values;
};
