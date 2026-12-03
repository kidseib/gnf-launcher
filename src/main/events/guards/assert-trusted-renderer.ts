import { app, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { WindowManager } from "../../services/window-manager";
import { isTrustedEpicSender } from "../epic/epic-ipc-sender";

/**
 * Provider-neutral renderer trust check.
 *
 * Upstream validates senders ad hoc per handler (the Epic handlers use this
 * logic through `assertTrustedEpicSender`). New surface — itch, providers,
 * plugins — must not copy that pattern with a provider-specific name, so the
 * implementation lives here and callers choose their own error code.
 */
const buildTrustedRendererUrls = (): string[] => {
  const rendererUrls = [
    pathToFileURL(path.join(__dirname, "../renderer/index.html")).href,
  ];

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    rendererUrls.push(process.env.ELECTRON_RENDERER_URL);
  }

  const subdomain = import.meta.env.MAIN_VITE_LAUNCHER_SUBDOMAIN;
  if (subdomain) {
    rendererUrls.push(
      `https://release-v${app.getVersion().replaceAll(".", "-")}.${subdomain}`
    );
  }

  return rendererUrls;
};

export const isTrustedRendererSender = (
  event: IpcMainInvokeEvent,
  allowBigPicture = false
): boolean => {
  const window = allowBigPicture
    ? WindowManager.appWindows.find(
        (candidate) => candidate?.webContents.id === event.sender.id
      )
    : WindowManager.mainWindow;
  const rendererUrls = buildTrustedRendererUrls();
  // The main window's own committed URL is authoritative. WindowManager
  // blocks cross-origin top-level navigation, so a hostile page cannot
  // replace it between load and this check. This also covers file-path
  // casing/encoding differences between loadFile and pathToFileURL.
  const loadedUrl = window?.webContents.getURL();
  if (loadedUrl) rendererUrls.push(loadedUrl);

  return isTrustedEpicSender(
    {
      id: event.sender.id,
      isMainFrame:
        !!window && event.senderFrame === window.webContents.mainFrame,
      url: event.senderFrame?.url ?? "",
    },
    window && !window.isDestroyed() ? window.webContents.id : null,
    rendererUrls
  );
};

export interface AssertTrustedRendererOptions {
  allowBigPicture?: boolean;
  /** Error code surfaced to the renderer; keep it stable per domain. */
  errorMessage?: string;
}

export const assertTrustedRendererSender = (
  event: IpcMainInvokeEvent,
  {
    allowBigPicture = false,
    errorMessage = "ipc-untrusted",
  }: AssertTrustedRendererOptions = {}
): void => {
  if (!isTrustedRendererSender(event, allowBigPicture)) {
    throw new Error(errorMessage);
  }
};
