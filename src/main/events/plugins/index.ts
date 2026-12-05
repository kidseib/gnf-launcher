import path from "node:path";

import { dialog } from "electron";

import { pluginService } from "@main/services/plugins/plugin-service";
import {
  PLUGIN_LEGACY_PACKAGE_EXTENSIONS,
  PLUGIN_PACKAGE_EXTENSION,
  type InstalledPlugin,
  type PluginProviderAction,
  type PluginProviderActionResult,
  type PluginProviderCredentialInput,
} from "../../../shared/plugins/types.js";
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
    title: "Install GNF plugin",
    filters: [
      {
        name: "GNF plugin package",
        extensions: [
          PLUGIN_PACKAGE_EXTENSION,
          ...PLUGIN_LEGACY_PACKAGE_EXTENSIONS,
          "zip",
        ],
      },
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
    title: "Install GNF plugin from folder",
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

const getTrustedPluginKeys = (event: Electron.IpcMainInvokeEvent) => {
  assertPluginRequest(event);
  return pluginService.listTrustedPluginKeys();
};

const addTrustedPluginKey = (
  event: Electron.IpcMainInvokeEvent,
  keyId: string,
  publicKey: string
) => {
  assertPluginRequest(event);
  if (
    typeof keyId !== "string" ||
    typeof publicKey !== "string" ||
    keyId.length > 120 ||
    publicKey.length > 4096
  ) {
    throw new Error("plugin/trusted-key-invalid");
  }
  return pluginService.addTrustedPluginKey(keyId, publicKey);
};

const removeTrustedPluginKey = (
  event: Electron.IpcMainInvokeEvent,
  keyId: string
) => {
  assertPluginRequest(event);
  if (typeof keyId !== "string" || keyId.length > 120) {
    throw new Error("plugin/trusted-key-id-invalid");
  }
  return pluginService.removeTrustedPluginKey(keyId);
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
  approvedPermissions: unknown,
  approvedVersion: unknown,
  approvedSha256: unknown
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
  if (
    typeof approvedVersion !== "string" ||
    typeof approvedSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(approvedSha256)
  ) {
    throw new Error("plugin/repository-approval-stale");
  }
  const plugin = await pluginService.installFromRepository(
    repositoryUrl,
    pluginId,
    approvedPermissions,
    { version: approvedVersion, sha256: approvedSha256 }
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

const providerOperations = new Map<
  string,
  {
    senderId: number;
    providerId: string;
    controller: AbortController;
  }
>();

const runProviderLibraryOperation = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string,
  providerId: string,
  mode: "browse" | "import",
  input?: unknown
) => {
  assertPluginRequest(event, pluginId);
  if (
    typeof providerId !== "string" ||
    providerId.length > 200 ||
    !/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(providerId)
  ) {
    throw new Error("plugin/provider-not-declared");
  }
  let credential: PluginProviderCredentialInput | undefined;
  if (input !== undefined) {
    const raw = input as Partial<PluginProviderCredentialInput> | null;
    if (
      !raw ||
      typeof raw.key !== "string" ||
      typeof raw.value !== "string" ||
      !raw.value.trim() ||
      Buffer.byteLength(raw.value) > 32 * 1024
    ) {
      throw new Error("plugin/invalid-credential");
    }
    credential = {
      key: raw.key,
      value: raw.value,
      persist: raw.persist === true,
    };
  }

  if (providerOperations.has(pluginId))
    throw new Error("plugin/import-in-progress");
  const sender = event.sender;
  const controller = new AbortController();
  const abort = () => controller.abort();
  sender.once("destroyed", abort);
  providerOperations.set(pluginId, {
    senderId: sender.id,
    providerId,
    controller,
  });
  const options = {
    credential,
    signal: controller.signal,
    requireDeclaredCredential: true,
    onProgress: (
      progress: import("../../../shared/plugins/types.js").PluginProviderProgress
    ) => {
      if (!sender.isDestroyed())
        sender.send("on-plugin-provider-progress", {
          pluginId,
          providerId,
          ...progress,
        });
    },
  };
  try {
    return mode === "browse"
      ? await pluginService.browseProvider(pluginId, providerId, options)
      : await pluginService.importProvider(pluginId, providerId, options);
  } finally {
    sender.removeListener("destroyed", abort);
    providerOperations.delete(pluginId);
    if (!sender.isDestroyed()) sender.send("on-plugins-updated");
  }
};

const runPluginProviderAction = async (
  event: Electron.IpcMainInvokeEvent,
  pluginId: string,
  providerId: string,
  action: string,
  objectId: string,
  destination?: unknown
): Promise<PluginProviderActionResult> => {
  assertPluginRequest(event, pluginId);
  if (
    typeof providerId !== "string" ||
    !/^[a-z0-9]+(?:[.-][a-z0-9]+)+$/.test(providerId)
  ) {
    throw new Error("plugin/provider-not-declared");
  }
  if (
    action !== "launch" &&
    action !== "install" &&
    action !== "update" &&
    action !== "uninstall"
  ) {
    throw new Error("plugin/provider-action-not-declared");
  }
  if (
    typeof objectId !== "string" ||
    objectId.length === 0 ||
    objectId.length > 200
  ) {
    throw new Error("plugin/game-not-found");
  }
  if (
    destination !== undefined &&
    (typeof destination !== "string" ||
      destination.length === 0 ||
      destination.length > 4_096 ||
      !path.isAbsolute(destination) ||
      destination.includes("\0"))
  ) {
    throw new Error("plugin/provider-destination-invalid");
  }

  return pluginService.runProviderAction(
    pluginId,
    providerId,
    action as PluginProviderAction,
    objectId,
    { destination: destination as string | undefined }
  );
};

const getPluginProviderInstallTarget = (
  event: Electron.IpcMainInvokeEvent,
  shop: string,
  objectId: string
) => {
  assertPluginRequest(event);
  if (
    typeof shop !== "string" ||
    shop.length === 0 ||
    shop.length > 40 ||
    typeof objectId !== "string" ||
    objectId.length === 0 ||
    objectId.length > 200
  ) {
    return null;
  }
  return pluginService.findProviderForGame(
    shop as Parameters<typeof pluginService.findProviderForGame>[0],
    objectId
  );
};

const listPluginProviderJobs = (event: Electron.IpcMainInvokeEvent) => {
  assertPluginRequest(event);
  return pluginService.getProviderJobService().list();
};

const cancelPluginProviderJob = (
  event: Electron.IpcMainInvokeEvent,
  jobId: string
) => {
  assertPluginRequest(event);
  return pluginService.cancelProviderJob(jobId);
};

const retryPluginProviderJob = (
  event: Electron.IpcMainInvokeEvent,
  jobId: string
) => {
  assertPluginRequest(event);
  return pluginService.retryProviderJob(jobId);
};

const dismissPluginProviderJob = async (
  event: Electron.IpcMainInvokeEvent,
  jobId: string
) => {
  assertPluginRequest(event);
  await pluginService.getProviderJobService().dismiss(jobId);
  return true;
};

const pausePluginProviderJob = (
  event: Electron.IpcMainInvokeEvent,
  jobId: string
) => {
  assertPluginRequest(event);
  return pluginService.getProviderJobService().pause(jobId);
};

const resumePluginProviderJob = (
  event: Electron.IpcMainInvokeEvent,
  jobId: string
) => {
  assertPluginRequest(event);
  return pluginService.getProviderJobService().resume(jobId);
};

registerEvent("getPlugins", listPlugins);
registerEvent("runPluginProviderAction", runPluginProviderAction, {
  jsonSafeResult: true,
});
registerEvent(
  "getPluginProviderInstallTarget",
  getPluginProviderInstallTarget,
  { jsonSafeResult: true }
);
registerEvent("listPluginProviderJobs", listPluginProviderJobs, {
  jsonSafeResult: true,
});
registerEvent("cancelPluginProviderJob", cancelPluginProviderJob, {
  jsonSafeResult: true,
});
registerEvent("pausePluginProviderJob", pausePluginProviderJob, {
  jsonSafeResult: true,
});
registerEvent("dismissPluginProviderJob", dismissPluginProviderJob, {
  jsonSafeResult: true,
});
registerEvent("retryPluginProviderJob", retryPluginProviderJob, {
  jsonSafeResult: true,
});
registerEvent("resumePluginProviderJob", resumePluginProviderJob, {
  jsonSafeResult: true,
});
registerEvent("getTrustedPluginKeys", getTrustedPluginKeys, {
  jsonSafeResult: true,
});
registerEvent("addTrustedPluginKey", addTrustedPluginKey, {
  jsonSafeResult: true,
});
registerEvent("removeTrustedPluginKey", removeTrustedPluginKey, {
  jsonSafeResult: true,
});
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
registerEvent(
  "importPluginProvider",
  (event, pluginId, providerId, credential) =>
    runProviderLibraryOperation(
      event,
      pluginId,
      providerId,
      "import",
      credential
    ),
  { jsonSafeResult: true }
);
registerEvent(
  "browsePluginProvider",
  (event, pluginId, providerId, credential) =>
    runProviderLibraryOperation(
      event,
      pluginId,
      providerId,
      "browse",
      credential
    ),
  { jsonSafeResult: true }
);
registerEvent(
  "cancelPluginProviderOperation",
  (event, pluginId, providerId) => {
    assertPluginRequest(event, pluginId);
    const operation = providerOperations.get(pluginId);
    if (
      !operation ||
      operation.providerId !== providerId ||
      operation.senderId !== event.sender.id
    )
      return false;
    operation.controller.abort();
    return true;
  }
);

registerEvent(
  "hasPluginProviderCredential",
  async (event, pluginId: string, providerId: string) => {
    assertPluginRequest(event, pluginId);
    return pluginService.hasProviderCredential(pluginId, providerId);
  }
);

registerEvent(
  "forgetPluginProviderCredential",
  async (event, pluginId: string, providerId: string) => {
    assertPluginRequest(event, pluginId);
    await pluginService.forgetProviderCredential(pluginId, providerId);
  }
);
