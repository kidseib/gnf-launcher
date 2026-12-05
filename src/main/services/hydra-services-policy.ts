import type { UserPreferences } from "@types";

export const isHydraServicesEnabled = (
  preferences: Pick<UserPreferences, "hydraServicesEnabled"> | null | undefined
) => preferences?.hydraServicesEnabled !== false;
