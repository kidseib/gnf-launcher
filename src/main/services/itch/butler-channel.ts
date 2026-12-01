/** Pure platform mapping, kept free of Electron imports for tests. */
export const getButlerChannel = (
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string => {
  const architecture = arch === "arm64" ? "arm64" : "amd64";
  if (platform === "win32") return `windows-${architecture}`;
  if (platform === "darwin") return `darwin-${architecture}`;
  return `linux-${architecture}`;
};

export const getButlerExecutableName = (
  platform: NodeJS.Platform = process.platform
) => (platform === "win32" ? "butler.exe" : "butler");
