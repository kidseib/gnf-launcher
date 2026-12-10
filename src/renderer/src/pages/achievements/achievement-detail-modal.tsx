import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { UserAchievement } from "@types";
import {
  formatAchievementUnlockDateTime,
  formatAchievementUnlockPercentage,
} from "@shared";
import { Modal } from "@renderer/components";
import { AchievementIcon } from "./achievement-icon";
import { getAchievementDetailView } from "./achievement-detail";
import "./achievement-detail-modal.scss";

interface AchievementDetailModalProps {
  achievement: UserAchievement | null;
  onClose: () => void;
}

/**
 * Detail panel for one achievement. The name, description and icon come from
 * the row the list already shows, so the panel is never empty. Only the
 * souvenir image is remote: it shows a plain message when it cannot load.
 */
export function AchievementDetailModal({
  achievement,
  onClose,
}: Readonly<AchievementDetailModalProps>) {
  const { t, i18n } = useTranslation("achievement");
  const [failedSouvenir, setFailedSouvenir] = useState<string | null>(null);

  const view = achievement ? getAchievementDetailView(achievement) : null;
  const souvenirFailed = Boolean(
    view?.souvenir && failedSouvenir === view.souvenir
  );

  const unlockLabel =
    view?.unlocked && view.unlockTime != null
      ? t("unlocked_at", {
          date: formatAchievementUnlockDateTime(view.unlockTime, i18n.language),
        })
      : t("locked");

  return (
    <Modal visible={view !== null} onClose={onClose} title={view?.title}>
      {view && (
        <div className="achievement-detail">
          <div className="achievement-detail__header">
            <div className="achievement-detail__icon">
              {view.icon ? (
                <AchievementIcon
                  src={view.icon}
                  alt={view.title}
                  locked={!view.unlocked}
                />
              ) : null}
            </div>

            <div className="achievement-detail__copy">
              <h3 className="achievement-detail__title">{view.title}</h3>
              {view.description && (
                <p className="achievement-detail__description">
                  {view.description}
                </p>
              )}
              <div className="achievement-detail__meta">
                <small className="achievement-detail__unlock">
                  {unlockLabel}
                </small>
                {view.unlockPercentage != null && (
                  <small className="achievement-detail__percentage">
                    {t("unlock_percentage_tooltip", {
                      percentage: formatAchievementUnlockPercentage(
                        view.unlockPercentage,
                        i18n.language
                      ),
                    })}
                  </small>
                )}
                {view.points != null && (
                  <small className="achievement-detail__points">
                    {t("achievement_earn_points", { points: view.points })}
                  </small>
                )}
              </div>
            </div>
          </div>

          {view.souvenir && (
            <div className="achievement-detail__souvenir">
              {souvenirFailed ? (
                <p className="achievement-detail__note">
                  {t("souvenir_image_unavailable")}
                </p>
              ) : (
                <img
                  className="achievement-detail__souvenir-image"
                  src={view.souvenir}
                  alt={t("souvenir_alt", { achievement: view.title })}
                  loading="lazy"
                  onError={() => setFailedSouvenir(view.souvenir ?? null)}
                />
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
