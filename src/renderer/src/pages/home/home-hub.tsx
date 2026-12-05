import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Download, Puzzle, RefreshCw, Sparkles } from "lucide-react";

import { useInstalledPlugins, useLibrary } from "@renderer/hooks";
import { isGameInstalled } from "@renderer/helpers";
import {
  summarizeDownloads,
  summarizeHub,
  type HubAccountInput,
  type HubProviderChip,
  type HubProviderDetail,
  type HubRecompInput,
} from "@shared";

const INTEGRATIONS_PATH = "/settings?tab=integrations";
const PLUGINS_PATH = "/settings?tab=plugins";

type AsyncState<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "error" };

/**
 * One read, one lifecycle. Provider statuses are independent so a slow reader
 * (RecompLauncher used to check GitHub here) can never hold up another card,
 * and a failed read stays distinguishable from a valid "signed out".
 */
const useAsyncState = <T,>(read: () => Promise<T>): AsyncState<T> => {
  const [state, setState] = useState<AsyncState<T>>({ status: "loading" });

  useEffect(() => {
    let alive = true;

    read()
      .then((value) => {
        if (alive) setState({ status: "ready", value });
      })
      .catch(() => {
        if (alive) setState({ status: "error" });
      });

    return () => {
      alive = false;
    };
  }, [read]);

  return state;
};

const readGogStatus = () => window.electron.getGogAccountStatus();
const readItchStatus = () => window.electron.getItchAccountStatus();
const readRecompLauncherStatus = () =>
  window.electron.getRecompLauncherInstalledStatus();
const readPreferences = () => window.electron.getUserPreferences();

/**
 * Home's hub strip: what the launcher knows about this profile right now, the
 * live download queue and save-sync ownership. Every value is read from the
 * app's own state; nothing here is inferred or placeholder.
 */
export function HomeHub() {
  const navigate = useNavigate();
  const { t } = useTranslation("home");
  const { library, downloadLibrary } = useLibrary();
  const { plugins, loaded: pluginsLoaded } = useInstalledPlugins();

  const gogState = useAsyncState(readGogStatus);
  const itchState = useAsyncState(readItchStatus);
  const recompState = useAsyncState(readRecompLauncherStatus);
  const preferencesState = useAsyncState(readPreferences);

  const gog = useMemo(() => {
    if (gogState.status === "loading") return undefined;
    if (gogState.status === "error") return null;
    // A refresh GOG rejected or could not reach is not a signed-out account;
    // show the neutral unavailable chip instead of asking for a sign-in.
    if (gogState.value.state === "error") return null;
    return {
      connected: gogState.value.connected,
      username: gogState.value.username,
    } satisfies HubAccountInput;
  }, [gogState]);

  const itch = useMemo(() => {
    if (itchState.status === "loading") return undefined;
    if (itchState.status === "error") return null;
    return {
      connected: itchState.value.connected,
      username: itchState.value.username,
    } satisfies HubAccountInput;
  }, [itchState]);

  const recomplauncher = useMemo(() => {
    if (recompState.status === "loading") return undefined;
    if (recompState.status === "error") return null;
    return {
      supported: recompState.value.supported,
      installedVersion: recompState.value.installedVersion,
      external: recompState.value.external,
    } satisfies HubRecompInput;
  }, [recompState]);

  const summary = useMemo(
    () =>
      summarizeHub({
        libraryCount: library.length,
        installedCount: library.filter(isGameInstalled).length,
        gog,
        itch,
        recomplauncher,
      }),
    [gog, itch, library, recomplauncher]
  );

  const downloads = summarizeDownloads(
    downloadLibrary.map((game) => ({
      status: game.download?.status ?? null,
      progress: game.download?.progress ?? null,
    }))
  );

  const syncFolder =
    preferencesState.status === "ready"
      ? (preferencesState.value?.saveSyncFolderPath ?? null)
      : null;

  return (
    <section className="home__hub" aria-labelledby="home-hub-title">
      <div className="home__hub-main">
        <span className="home__eyebrow">{t("hub_eyebrow")}</span>
        <h2 id="home-hub-title">
          {t("hub_games", { count: summary.games })}
          <span className="home__hub-separator" aria-hidden="true">
            ·
          </span>
          <span className="home__hub-installed">
            {t("hub_installed", { count: summary.installed })}
          </span>
        </h2>

        <ul className="home__hub-chips" aria-label={t("hub_provider_status")}>
          {summary.chips.map((chip) => (
            <li key={chip.id}>
              <button
                type="button"
                className="home__hub-chip"
                data-state={chip.state}
                onClick={() => navigate(INTEGRATIONS_PATH)}
                title={t("hub_open_integrations")}
              >
                <span className="home__hub-chip-dot" aria-hidden="true" />
                <span className="home__hub-chip-label">{chip.label}</span>
                <span className="home__hub-chip-detail">
                  {providerDetail(chip, t)}
                </span>
              </button>
            </li>
          ))}

          <li>
            <button
              type="button"
              className="home__hub-pill home__hub-pill--ready"
              onClick={() => navigate(INTEGRATIONS_PATH)}
            >
              <Sparkles size={12} aria-hidden="true" />
              {summary.checking
                ? t("hub_checking")
                : t("hub_ready", {
                    ready: summary.readyProviders,
                    total: summary.chips.length,
                  })}
            </button>
          </li>

          <li>
            <button
              type="button"
              className="home__hub-pill home__hub-pill--plugins"
              onClick={() => navigate(PLUGINS_PATH)}
            >
              <Puzzle size={12} aria-hidden="true" />
              {pluginsLoaded
                ? t("hub_plugins", {
                    enabled: plugins.filter((plugin) => plugin.enabled).length,
                    total: plugins.length,
                  })
                : t("hub_checking_short")}
            </button>
          </li>

          <li>
            <button
              type="button"
              className="home__hub-pill home__hub-pill--downloads"
              data-busy={downloads.count > 0}
              onClick={() => navigate("/downloads")}
            >
              <Download size={12} aria-hidden="true" />
              {downloads.count
                ? t("hub_downloads", {
                    count: downloads.count,
                    progress: downloads.progress,
                  })
                : t("hub_no_downloads")}
            </button>
          </li>

          <li>
            <button
              type="button"
              className="home__hub-pill home__hub-pill--sync"
              data-on={Boolean(syncFolder)}
              onClick={() => navigate(PLUGINS_PATH)}
              title={t("hub_sync_title")}
            >
              <RefreshCw size={12} aria-hidden="true" />
              {preferencesState.status === "loading"
                ? t("hub_checking_short")
                : preferencesState.status === "error"
                  ? t("hub_sync_unavailable")
                  : syncFolder
                    ? t("hub_sync_on")
                    : t("hub_sync_off")}
            </button>
          </li>
        </ul>
      </div>
    </section>
  );
}

const providerDetail = (chip: HubProviderChip, t: TFunction): string => {
  const detail: HubProviderDetail = chip.detail;

  switch (detail.kind) {
    case "loading":
      return t("hub_checking_short");
    case "unavailable":
      return t("hub_unavailable");
    case "signed_out":
      return chip.id === "gog" ? t("hub_sign_in") : t("hub_connect");
    case "connected":
      return t("hub_connected");
    case "username":
      return detail.value;
    case "not_supported":
      return t("hub_not_supported");
    case "not_installed":
      return t("hub_not_installed");
    case "external":
      return t("hub_recomp_external");
    case "version":
      return t("hub_version", { version: detail.value });
  }
};
