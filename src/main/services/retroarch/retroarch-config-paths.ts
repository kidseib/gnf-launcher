import os from "node:os";
import path from "node:path";

export const retroArchConfigRoots = (
  executablePath: string,
  platform = process.platform,
  homeDir = os.homedir(),
  appData = process.env.APPDATA
): string[] => {
  // Resolve with the target platform's separators, not the host's, so tests
  // and diagnostics produce the same logical candidates on every runner.
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  if (executablePath.includes("org.libretro.RetroArch")) {
    return [
      pathApi.join(
        homeDir,
        ".var",
        "app",
        "org.libretro.RetroArch",
        "config",
        "retroarch"
      ),
    ];
  }

  const roots = [pathApi.dirname(executablePath)];
  if (platform === "win32") {
    if (appData) roots.push(pathApi.join(appData, "RetroArch"));
  } else if (platform === "darwin") {
    roots.push(
      pathApi.join(homeDir, "Library", "Application Support", "RetroArch")
    );
  } else {
    roots.push(pathApi.join(homeDir, ".config", "retroarch"));
  }
  return roots;
};

export const retroArchConfigCandidates = (
  executablePath: string,
  platform = process.platform,
  homeDir = os.homedir(),
  appData = process.env.APPDATA
) =>
  retroArchConfigRoots(executablePath, platform, homeDir, appData).flatMap(
    (root) => {
      const pathApi = platform === "win32" ? path.win32 : path.posix;
      return [
        pathApi.join(root, "retroarch.cfg"),
        pathApi.join(root, "config", "retroarch.cfg"),
      ];
    }
  );
