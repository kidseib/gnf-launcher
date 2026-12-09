/** A source records its feed URL, not necessarily the publisher homepage. */
export function getDownloadSourceWebsite(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return { host: url.host, href: url.origin };
  } catch {
    return null;
  }
}
