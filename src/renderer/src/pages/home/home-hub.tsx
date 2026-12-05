import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Download,
  Grid2X2,
  Library,
  Puzzle,
  Settings2,
  Sparkles,
} from "lucide-react";

import type { TFunction } from "i18next";

import { useInstalledPlugins, useLibrary } from "@renderer/hooks";
import { isGameInstalled } from "@renderer/helpers";
import {
  summarizeHub,
  type HubAccountInput,
  type HubProviderChip,
  type HubProviderDetail,
  type HubRecompInput,
} from "@shared";

const INTEGRATIONS_PATH = "/settings?tab=integrations";
const PLUGINS_PATH = "/settings?tab=plugins";

/**
 * Home's hub strip: what the launcher knows about this profile right now, the
 * live download queue, and the screens a tester needs. Each provider is read
 * independently, so a slow status call (RecompLauncher checks GitHub) can never
 * hold up the rest of the strip.
 */
export function HomeHub() {
  const navigate = useNavigate();
  const { t } = useTranslation("home");
  const { library, downloadLibrary } = useLibrary();
  const { plugins, loaded: pluginsLoaded } = useInstalledPlugins();

  // `undefined` = still loading, `null` = the read failed.
  const [gog, setGog] = useState<HubAccountInput | null | undefined>();
  const [itch, setItch] = useState<HubAccountInput | null | undefined>();
  const [recomplauncher, setRecompLauncher] = useState<
    HubRecompInput | null | undefined
  >();

  useEffect(() => {
    let alive = true;

    window.electron
      .getGogAccountStatus()
      .then((status) => {
        if (alive) {
          setGog({ connected: status.connected, username: status.username });
        }
      })
      .catch(() => {
        if (alive) setGog(null);
      });

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;

    window.electron
      .getItchAccountStatus()
      .then((status) => {
        if (alive) {
          setItch({ connected: status.connected, username: status.username });
        }
      })
      .catch(() => {
        if (alive) setItch(null);
      });

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;

    window.electron
      .getRecompLauncherAppStatus()
      .then((status) => {
        if (alive) {
          setRecompLauncher({
            supported: status.supported,
            installedVersion: status.installedVersion,
          });
        }
      })
      .catch(() => {
        if (alive) setRecompLauncher(null);
      });

    return () => {
      alive = false;
    };
  }, []);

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

  const activeDownloads = downloadLibrary.filter(
    (game) =>
      game.download?.status === "active" || game.download?.status === "waiting"
  );
  const downloadProgress = activeDownloads.length
    ? Math.round(
        (activeDownloads.reduce(
          (total, game) => total + (game.download?.progress ?? 0),
          0
        ) /
          activeDownloads.length) *
          100
      )
    : 0;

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
              data-busy={activeDownloads.length > 0}
              onClick={() => navigate("/downloads")}
            >
              <Download size={12} aria-hidden="true" />
              {activeDownloads.length
                ? t("hub_downloads", {
                    count: activeDownloads.length,
                    progress: downloadProgress,
                  })
                : t("hub_no_downloads")}
            </button>
          </li>
        </ul>
      </div>

      <div className="home__hub-actions">
        <button type="button" onClick={() => navigate("/library")}>
          <Grid2X2 size={15} aria-hidden="true" />
          {t("library", { ns: "sidebar" })}
        </button>
        <button type="button" onClick={() => navigate("/catalogue")}>
          <Library size={15} aria-hidden="true" />
          {t("catalogue", { ns: "sidebar" })}
        </button>
        <button type="button" onClick={() => navigate("/downloads")}>
          <Download size={15} aria-hidden="true" />
          {t("downloads", { ns: "sidebar" })}
        </button>
        <button type="button" onClick={() => navigate("/settings")}>
          <Settings2 size={15} aria-hidden="true" />
          {t("settings", { ns: "sidebar" })}
        </button>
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
    case "version":
      return t("hub_version", { version: detail.value });
  }
};
