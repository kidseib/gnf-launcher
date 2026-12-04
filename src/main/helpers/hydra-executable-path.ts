const getSnapExecutablePath = () => {
  const snapInstanceName = process.env.SNAP_INSTANCE_NAME;

  if (!snapInstanceName) return null;

  const snapName = process.env.SNAP_NAME ?? snapInstanceName.split("_")[0];
  const snapAppName = process.env.SNAP_APP_NAME ?? snapName;
  const commandName =
    snapAppName === snapName
      ? snapInstanceName
      : `${snapInstanceName}.${snapAppName}`;

  return `/snap/bin/${commandName}`;
};

export const getHydraExecutablePath = () =>
  process.env.APPIMAGE ||
  process.env.PORTABLE_EXECUTABLE_FILE ||
  getSnapExecutablePath() ||
  process.execPath;

/**
 * A shortcut created beside a portable exe has no explicit AppUserModelID, so
 * Windows groups it by its target path. Using that same path as the running
 * window's identity keeps a pinned portable launcher to one taskbar entry
 * instead of a second one next to the running window.
 */
export const getAppUserModelId = ({
  isPortable,
  appId,
  stableExecutablePath,
}: {
  isPortable: boolean;
  appId: string;
  stableExecutablePath?: string;
}) => (isPortable && stableExecutablePath ? stableExecutablePath : appId);
