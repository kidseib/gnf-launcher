import { getSourceWebsite } from "../../../../shared/source-websites.js";

/**
 * The link shown next to a source name. It comes from the shared source table
 * only: a feed URL is never used, because a feed (or plugin) host is not the
 * source's website. A source without an entry is rendered as plain text.
 */
export function getDownloadSourceWebsite(name: string) {
  const website = getSourceWebsite(name);
  if (!website) return null;
  try {
    const url = new URL(website);
    return { host: url.host, href: url.origin };
  } catch {
    return null;
  }
}
