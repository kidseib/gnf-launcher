import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import {
  SettingsContextConsumer,
  SettingsContextProvider,
} from "@renderer/context";
import { SettingsAccount } from "./settings-account";
import { useFeature, useUserDetails } from "@renderer/hooks";
import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import "./settings.scss";
import {
  BellIcon,
  CloudIcon,
  DownloadIcon,
  GearIcon,
  LinkIcon,
  PlayIcon,
  VideoIcon,
  ShieldCheckIcon,
} from "@primer/octicons-react";
import { Camera, Gamepad2, Puzzle, Wrench } from "lucide-react";
import { SettingsContextGeneral } from "./settings-context-general";
import { SettingsContextDownloads } from "./settings-context-downloads";
import { SettingsContextDownloadSources } from "./settings-context-download-sources";
import { SettingsContextNotifications } from "./settings-context-notifications";
import { SettingsContextContentGameplay } from "./settings-context-content-gameplay";
import { SettingsContextScreenshots } from "./settings-context-screenshots";
import { SettingsContextIntegrations } from "./settings-context-integrations";
import { SettingsContextCompatibility } from "./settings-context-compatibility";
import { SettingsContextBigPicture } from "./settings-context-big-picture";
import { SettingsContextEmulation } from "./emulation/settings-context-emulation";
import { SettingsPlugins } from "./settings-plugins";
import { SettingsContextSaveSync } from "./settings-context-save-sync";
import { SettingsHydraServices } from "./settings-hydra-services";
import { SAVE_SYNC_SHIPPED } from "@shared";

interface SettingsSidebarButtonProps {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}

function SettingsSidebarButton({
  active,
  onClick,
  children,
}: SettingsSidebarButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (active) {
      ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [active]);

  return (
    <button
      ref={ref}
      type="button"
      className={`settings__sidebar-button ${
        active ? "settings__sidebar-button--active" : ""
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export default function Settings() {
  const { t } = useTranslation("settings");
  const [, setSearchParams] = useSearchParams();

  const { userDetails } = useUserDetails();
  const { isFeatureEnabled, Feature } = useFeature();
  const isScreenshotsEnabled = isFeatureEnabled(Feature.Screenshots);

  const categories = useMemo(
    () => [
      {
        id: "general" as const,
        label: t("general"),
        icon: <GearIcon size={16} />,
      },
      {
        id: "downloads" as const,
        label: t("downloads"),
        icon: <DownloadIcon size={16} />,
      },
      {
        id: "download_sources" as const,
        label: t("download_sources"),
        icon: <LinkIcon size={16} />,
      },
      {
        id: "notifications" as const,
        label: t("notifications"),
        icon: <BellIcon size={16} />,
      },
      {
        id: "content_gameplay" as const,
        label: t("content_gameplay"),
        icon: <PlayIcon size={16} />,
      },
      ...(isScreenshotsEnabled
        ? [
            {
              id: "screenshots" as const,
              label: t("screenshots_category"),
              icon: <Camera size={16} />,
            },
          ]
        : []),
      {
        id: "hydra_services" as const,
        label: t("hydra_services"),
        icon: <ShieldCheckIcon size={16} />,
      },
      {
        id: "integrations" as const,
        label: t("integrations"),
        icon: <CloudIcon size={16} />,
      },
      ...(SAVE_SYNC_SHIPPED
        ? [
            {
              id: "save_sync" as const,
              label: "Save sync",
              icon: <CloudIcon size={16} />,
            },
          ]
        : []),
      {
        id: "plugins" as const,
        label: t("extensions"),
        icon: <Puzzle size={16} />,
      },
      {
        id: "compatibility" as const,
        label: t("compatibility"),
        icon: <Wrench size={16} />,
      },
      ...(userDetails
        ? [
            {
              id: "account_privacy" as const,
              label: `${t("account")} & ${t("privacy")}`,
              icon: <ShieldCheckIcon size={16} />,
            },
          ]
        : []),
      {
        id: "big_picture" as const,
        label: t("big_picture"),
        icon: <VideoIcon size={16} />,
      },
      {
        id: "emulation" as const,
        label: t("emulation"),
        icon: <Gamepad2 size={16} />,
        group: "classics" as const,
      },
    ],
    [t, userDetails, isScreenshotsEnabled]
  );

  return (
    <SettingsContextProvider>
      <SettingsContextConsumer>
        {({ currentCategoryId, setCurrentCategoryId, appearance }) => {
          const currentCategory =
            categories.find((category) => category.id === currentCategoryId) ??
            categories[0];
          const selectedCategoryId = currentCategory.id;

          const renderCategory = () => {
            if (selectedCategoryId === "general") {
              return <SettingsContextGeneral appearance={appearance} />;
            }

            if (selectedCategoryId === "downloads") {
              return <SettingsContextDownloads />;
            }

            if (selectedCategoryId === "download_sources") {
              return <SettingsContextDownloadSources />;
            }

            if (selectedCategoryId === "notifications") {
              return <SettingsContextNotifications />;
            }

            if (selectedCategoryId === "content_gameplay") {
              return <SettingsContextContentGameplay />;
            }

            if (selectedCategoryId === "screenshots") {
              return <SettingsContextScreenshots />;
            }

            if (selectedCategoryId === "hydra_services") {
              return <SettingsHydraServices />;
            }

            if (selectedCategoryId === "integrations") {
              return <SettingsContextIntegrations />;
            }

            if (SAVE_SYNC_SHIPPED && selectedCategoryId === "save_sync") {
              return <SettingsContextSaveSync />;
            }

            if (selectedCategoryId === "plugins") {
              return <SettingsPlugins />;
            }

            if (selectedCategoryId === "compatibility") {
              return <SettingsContextCompatibility />;
            }

            if (selectedCategoryId === "big_picture") {
              return <SettingsContextBigPicture />;
            }

            if (selectedCategoryId === "emulation") {
              return <SettingsContextEmulation />;
            }

            return <SettingsAccount />;
          };

          return (
            <section className="settings__container">
              <div className="settings__content">
                <aside className="settings__sidebar">
                  {categories.map((category, index) => {
                    const prevGroup =
                      index > 0
                        ? (categories[index - 1] as { group?: string }).group
                        : undefined;
                    const currentGroup = (category as { group?: string }).group;
                    const showGroupHeader =
                      currentGroup && currentGroup !== prevGroup;

                    return (
                      <Fragment key={category.id}>
                        {showGroupHeader && (
                          <div className="settings__sidebar-group">
                            <div className="settings__sidebar-divider" />
                            <span className="settings__sidebar-group-label">
                              {currentGroup === "classics"
                                ? t("classics_group")
                                : currentGroup}
                            </span>
                          </div>
                        )}
                        <SettingsSidebarButton
                          active={currentCategory.id === category.id}
                          onClick={() => {
                            setCurrentCategoryId(category.id);
                            // Keep the tab in the URL so the global sidebar
                            // highlights the section actually on screen. The
                            // other params belong to one-shot deep links and
                            // must not outlive the section they opened.
                            const next = new URLSearchParams({
                              tab: category.id,
                            });
                            setSearchParams(next, { replace: true });
                          }}
                        >
                          <span className="settings__sidebar-button-icon">
                            {category.icon}
                          </span>
                          <span className="settings__sidebar-button-label">
                            {category.label}
                          </span>
                        </SettingsSidebarButton>
                      </Fragment>
                    );
                  })}
                </aside>

                <div className="settings__panel">
                  {selectedCategoryId !== "emulation" && (
                    <h2>{currentCategory.label}</h2>
                  )}
                  {renderCategory()}
                </div>
              </div>
            </section>
          );
        }}
      </SettingsContextConsumer>
    </SettingsContextProvider>
  );
}
