import { dialog } from "electron";

import { pluginService } from "@main/services/plugins/plugin-service";
import type { InstalledPlugin } from "../../../shared/plugins/types.js";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";
import { registerEvent } from "../register-event";

const assertPluginRequest = (
  event: Electron.IpcMainInvokeEvent,
  pluginId?: unknown
) => {
  assertTrustedRendererSender(event, {
    errorMessage: "plugins-ipc-untrusted",
  });
  if (pluginId !== undefined) {
    if (
      typeof pluginId !== "string" ||
      !/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(pluginId) ||
      pluginId.length > 200
    ) {
      throw new Error("plugin/invalid-id");
    }
  }
};

const listPlugins = (event: Electron.IpcMainInvokeEvent) => {
  assertPluginRequest(event);
  return pluginService.list();
};

const getPluginUnsignedSetting = (event: Electron.IpcMainInvokeEvent) => {
  assertPluginRequest(event);
  return pluginService.isUnsignedAllowed();
};

const setPluginUnsignedSetting = async (
  event: Electron.IpcMainInvokeEvent,
  allowUnsigned: boolean
) => {
  assertPluginRequest(event);
  await pluginService.setAllowUnsigned(Boolean(allowUnsigned));
};

const installPlugin = async (
  event: Electron.IpcMainInvokeEvent
): Promise<InstalledPlugin | null> => {
  assertPluginRequest(event);
  const result = await dialog.showOpenDialog({
    title: "Install Hydra plugin",
    filters: [
      { name: "Hydra plugin package", extensions: ["hydraplugin", "zip"] },
    ],
    properties: ["openFile"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;

  const plugin = await pluginService.installFromPath(result.filePaths[0]!);
  event.sender.send("on-plugins-updated");
  return plugin;
};

const installPluginFromFolder = async (
  event: Electron.IpcMainInvokeEvent
): Promise<InstalledPlugin | null> => {
  assertPluginRequest(event);
  const result = await dialog.showOpenDialog({
    title: "Install Hydra plugin from folder",
    properties: ["openDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;

  const plugin = await pluginService.installFromPath(result.filePaths[0]!);
  event.sender.send("on-plugins-updated");
  return plugin;
};

const getPluginRepositories = (event: Electron.IpcMainInvokeEvent) => {
  assertPluginRequest(event);
  return pluginService.listRepositories();
};

const addPluginRepository = (
  event: Electron.IpcMainInvokeEvent,
  url: string
) => {
  assertPluginRequest(event);
  if (typeof url !== "string" || url.length === 0 || url.length > 2048) {
    throw new Error("plugin/repository-invalid-url");
  }
  return pluginService.addRepository(url);
};

const removePluginRepository = (
  event: Electron.IpcMainInvokeEvent,
  url: string
) => {
  assertPluginRequest(event);
  if (typeof url !== "string" || url.length === 0 || url.length > 2048) {
    throw new Error("plugin/repository-invalid-url");
  }
  return pluginService.removeRepository(url);
};

const refreshPluginRepositories = (event: Electron.IpcMainInvokeEvent) => {
  assertPluginRequest(event);
  return pluginService.refreshRepositories();
};

const installPluginFromRepository = async (
  event: Electron.IpcMainInvokeEvent,
  repositoryUrl: string,
  pluginId: string,
  approvedPermissions: unknown
): Promise<InstalledPlugin> => {
  assertPluginRequest(event, pluginId);
  if (typeof repositoryUrl !== "string" || repositoryUrl.length > 2048) {
    throw new Error("plugin/repository-invalid-url");
  }
  if (
    !Array.isArray(approvedPermissions) ||
    approvedPermissions.length > 32 ||
    approvedPermissions.some((permission) => typeof permission !== "string")
  ) {
    throw new Error("plugin/repository-permissions-not-approved");
  }
  const plugin = await pluginService.installFromRepository(
    repositoryUrl,
    pluginId,
    approvedPermissions
  );
  event.sender.send("on-plugins-updated");
  return plugin;
};

const setPluginEnabled = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string,
  enabled: boolean
) => {
  assertPluginRequest(event, pluginId);
  await pluginService.setEnabled(pluginId, Boolean(enabled));
  event.sender.send("on-plugins-updated");
};

const uninstallPlugin = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string
) => {
  assertPluginRequest(event, pluginId);
  await pluginService.uninstall(pluginId);
  event.sender.send("on-plugins-updated");
};

const rollbackPlugin = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string
) => {
  assertPluginRequest(event, pluginId);
  const plugin = await pluginService.rollback(pluginId);
  event.sender.send("on-plugins-updated");
  return plugin;
};

const setPluginSettings = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string,
  values: unknown
) => {
  assertPluginRequest(event, pluginId);
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error("plugin/settings-invalid");
  }
  const settings = await pluginService.setSettings(pluginId, values);
  event.sender.send("on-plugins-updated");
  return settings;
};

const importPluginProvider = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string,
  providerId: string
) => {
  assertPluginRequest(event, pluginId);
  if (
    typeof providerId !== "string" ||
    !/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(providerId)
  ) {
    throw new Error("plugin/provider-not-declared");
  }
  return pluginService.importProvider(pluginId, providerId);
};

registerEvent("getPlugins", listPlugins);
registerEvent("getPluginRepositories", getPluginRepositories, {
  jsonSafeResult: true,
});
registerEvent("addPluginRepository", addPluginRepository, {
  jsonSafeResult: true,
});
registerEvent("removePluginRepository", removePluginRepository, {
  jsonSafeResult: true,
});
registerEvent("refreshPluginRepositories", refreshPluginRepositories, {
  jsonSafeResult: true,
});
registerEvent("installPluginFromRepository", installPluginFromRepository, {
  jsonSafeResult: true,
});
registerEvent("getPluginUnsignedSetting", getPluginUnsignedSetting);
registerEvent("setPluginUnsignedSetting", setPluginUnsignedSetting);
registerEvent("installPlugin", installPlugin);
registerEvent("installPluginFromFolder", installPluginFromFolder);
registerEvent("setPluginEnabled", setPluginEnabled);
registerEvent("uninstallPlugin", uninstallPlugin);
registerEvent("rollbackPlugin", rollbackPlugin);
registerEvent("setPluginSettings", setPluginSettings, {
  jsonSafeResult: true,
});
registerEvent("importPluginProvider", importPluginProvider, {
  jsonSafeResult: true,
});
