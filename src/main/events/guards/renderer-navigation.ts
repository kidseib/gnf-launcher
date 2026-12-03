import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Top-level navigation is allowed only within the renderer document that was
 * loaded into the main window. Hash routing does not trigger a navigation
 * event, so a full navigation to another file or another origin is a hostile
 * or accidental replacement of the trusted renderer.
 */
export const shouldPreventRendererNavigation = (
  currentUrl: string,
  targetUrl: string,
  initialLoad: boolean
): boolean => {
  // The very first load may legitimately redirect (http -> https, a release
  // CDN or a regional mirror) before any committed URL exists. Only that
  // initial load is exempt; every later navigation uses the committed URL.
  if (initialLoad) return false;
  return !isTrustedRendererNavigation(currentUrl, targetUrl);
};

export const isTrustedRendererNavigation = (
  currentUrl: string,
  targetUrl: string,
  platform: NodeJS.Platform = process.platform
): boolean => {
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl);

    if (current.protocol === "file:") {
      if (target.protocol !== "file:") return false;
      const currentPath = fileURLToPath(current);
      const targetPath = fileURLToPath(target);
      return platform === "win32"
        ? path.win32.normalize(currentPath).toLowerCase() ===
            path.win32.normalize(targetPath).toLowerCase()
        : path.normalize(currentPath) === path.normalize(targetPath);
    }

    return target.origin === current.origin;
  } catch {
    return false;
  }
};
