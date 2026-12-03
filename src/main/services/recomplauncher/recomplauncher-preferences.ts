import { db, levelKeys } from "@main/level";
import type { UserPreferences } from "@types";

const readPreferences = async (): Promise<UserPreferences | null> =>
  db
    .get<string, UserPreferences | null>(levelKeys.userPreferences, {
      valueEncoding: "json",
    })
    .catch(() => null);

/** A player-selected data folder or library.json for a portable install. */
export const getRecompLauncherLibraryPath = async (): Promise<
  string | null
> => {
  const preferences = await readPreferences();
  return preferences?.recompLauncherLibraryPath?.trim() || null;
};

/**
 * Persists the selected data folder. Detection is still performed on every
 * refresh, so a moved or removed folder stops being reported instead of
 * being trusted forever.
 */
export const setRecompLauncherLibraryPath = async (
  libraryPath: string | null
): Promise<void> => {
  const preferences = await readPreferences();
  await db.put<string, UserPreferences>(
    levelKeys.userPreferences,
    { ...preferences, recompLauncherLibraryPath: libraryPath },
    { valueEncoding: "json" }
  );
};
