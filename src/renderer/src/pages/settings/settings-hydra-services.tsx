import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { HYDRA_SERVICES } from "@shared";
import { CheckboxField } from "@renderer/components";
import { settingsContext } from "@renderer/context";
import { useAppSelector } from "@renderer/hooks";
import "./settings-context-integrations.scss";

export function SettingsHydraServices() {
  const { t } = useTranslation("settings");
  const { updateUserPreferences } = useContext(settingsContext);
  const preferences = useAppSelector((state) => state.userPreferences.value);
  const enabled = preferences?.hydraServicesEnabled !== false;

  return (
    <div className="settings-context-panel">
      <div className="settings-context-panel__group">
        <h3>{t("hydra_services")}</h3>
        <p>{t("hydra_services_description")}</p>

        <CheckboxField
          label={t("hydra_services_enabled")}
          checked={enabled}
          onChange={() =>
            updateUserPreferences({ hydraServicesEnabled: !enabled })
          }
        />
      </div>

      <div className="settings-context-panel__group">
        <h3>{t("hydra_services_included")}</h3>
        <ul>
          {HYDRA_SERVICES.domains.map((domain) => (
            <li key={domain}>
              {t(`hydra_services_domain_${domain.replace("-", "_")}`)}
            </li>
          ))}
        </ul>
        <p>{t("hydra_services_local_note")}</p>
        <p>{t("hydra_services_sync_note")}</p>
      </div>
    </div>
  );
}
