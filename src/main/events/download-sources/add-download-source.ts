import { registerEvent } from "../register-event";
import { HydraApi } from "@main/services/hydra-api";
import { withDownloadSourcesWrite } from "@main/services/download-sources-sync";
import { downloadSourcesSublevel } from "@main/level";
import type { DownloadSource } from "@types";
import { logger } from "@main/services";
import { AxiosError } from "axios";

const SOURCE_VALIDATION_TIMEOUT_MS = 30_000;

const describeApiError = (error: unknown): string => {
  if (error instanceof AxiosError) {
    const data = error.response?.data as
      | { message?: unknown }
      | string
      | undefined;

    if (typeof data === "string" && data.trim()) return data.trim();

    const message = (data as { message?: unknown } | undefined)?.message;
    if (typeof message === "string" && message.trim()) return message.trim();
    if (Array.isArray(message)) {
      const messages = message
        .map((entry) =>
          typeof entry === "string"
            ? entry
            : typeof entry === "object" && entry && "message" in entry
              ? String((entry as { message?: unknown }).message ?? "")
              : ""
        )
        .filter(Boolean);
      if (messages.length > 0) return messages.join("; ");
    }

    if (error.response) {
      return `The source service rejected the URL (HTTP ${error.response.status}).`;
    }

    if (
      error.code === "ECONNABORTED" ||
      error.code === "ETIMEDOUT" ||
      error.code === "ERR_CANCELED"
    ) {
      return "The source service timed out. Check your connection and try again.";
    }

    return "Could not reach the source service. Check your connection and try again.";
  }

  if (error instanceof Error && error.message.trim())
    return error.message.trim();
  return "Unknown error while validating the source.";
};

const addDownloadSource = async (
  _event: Electron.IpcMainInvokeEvent,
  url: string
) => {
  try {
    const existingSources = await downloadSourcesSublevel.values().all();
    const urlExists = existingSources.some((source) => source.url === url);

    if (urlExists) {
      throw new Error("Download source with this URL already exists");
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error("The download source URL is not a valid absolute URL.");
    }

    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error("The download source URL must use http or https.");
    }

    const downloadSource = await HydraApi.post<DownloadSource>(
      "/download-sources",
      {
        url,
      },
      { needsAuth: false, timeout: SOURCE_VALIDATION_TIMEOUT_MS }
    );

    if (HydraApi.isLoggedIn() && HydraApi.hasActiveSubscription()) {
      try {
        await HydraApi.post("/profile/download-sources", {
          urls: [url],
        });
      } catch (error) {
        logger.error("Failed to add download source to profile:", error);
      }
    }

    await withDownloadSourcesWrite(() =>
      downloadSourcesSublevel.put(downloadSource.id, {
        ...downloadSource,
        isRemote: true,
        createdAt: new Date().toISOString(),
      })
    );

    return downloadSource;
  } catch (error) {
    logger.error("Failed to add download source:", error);

    if (error instanceof Error && error.message.includes("already exists")) {
      throw error;
    }

    throw new Error(describeApiError(error));
  }
};

registerEvent("addDownloadSource", addDownloadSource);
