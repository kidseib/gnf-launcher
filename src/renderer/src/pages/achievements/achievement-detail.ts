import type { UserAchievement } from "@types";

/**
 * What the achievement detail panel shows. Every field comes from the
 * achievement row the page already has, so the panel still works when the
 * remote data is stale, offline or missing.
 */
export interface AchievementDetailView {
  title: string;
  description: string | null;
  icon: string | null;
  unlocked: boolean;
  unlockTime: number | null;
  unlockPercentage: number | null;
  points: number | null;
  souvenir: string | null;
}

export const getAchievementDetailView = (
  achievement: Pick<
    UserAchievement,
    | "name"
    | "displayName"
    | "description"
    | "icon"
    | "icongray"
    | "unlocked"
    | "unlockTime"
    | "globalUnlockPercentage"
    | "points"
    | "imageUrl"
  >
): AchievementDetailView => ({
  title: achievement.displayName?.trim() || achievement.name,
  description: achievement.description?.trim() || null,
  icon: achievement.icon?.trim() || achievement.icongray?.trim() || null,
  unlocked: Boolean(achievement.unlocked),
  unlockTime: achievement.unlockTime ?? null,
  unlockPercentage: achievement.globalUnlockPercentage ?? null,
  points: achievement.points ?? null,
  souvenir: achievement.unlocked ? (achievement.imageUrl ?? null) : null,
});
