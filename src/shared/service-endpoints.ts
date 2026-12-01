/**
 * Service endpoints used by the launcher.
 *
 * These defaults are the values the official Hydra 4.4.2 build baked into
 * `out/main` and `out/renderer` (verified by extracting the published deb).
 * They are public origins, not credentials, and can be overridden at build
 * time with the matching `MAIN_VITE_*` / `RENDERER_VITE_*` variables.
 *
 * A fork must never silently build with an empty API origin: every catalogue,
 * artwork and download-source request would go to a relative URL and fail.
 */
export const DEFAULT_SERVICE_ENDPOINTS = {
  api: "https://hydra-api-us-east-1.losbroxas.org",
  auth: "https://auth.hydra.losbroxas.org",
  checkout: "https://checkout.hydralauncher.gg",
  externalResources: "https://assets.hydralauncher.gg",
} as const;

export type ServiceEndpointName = keyof typeof DEFAULT_SERVICE_ENDPOINTS;

/**
 * Returns a usable absolute URL, or null when the value is empty or malformed.
 * Trailing slashes are removed so `${base}/path` never produces `//path`.
 */
export const normalizeServiceUrl = (
  value: string | undefined | null
): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname) return null;

    return trimmed.replace(/\/+$/, "");
  } catch {
    return null;
  }
};

export const resolveServiceUrl = (
  value: string | undefined | null,
  fallback: string
): string => normalizeServiceUrl(value) ?? fallback;

export const resolveOptionalServiceUrl = (
  value: string | undefined | null
): string | null => normalizeServiceUrl(value);

export const isLoopbackHostname = (hostname: string): boolean =>
  hostname === "localhost" ||
  hostname === "127.0.0.1" ||
  hostname === "[::1]" ||
  hostname === "::1";

export interface ServiceUrlValidation {
  ok: boolean;
  resolved: string | null;
  reason?: string;
}

/**
 * Validates an endpoint for a production build. Plain HTTP is accepted only
 * for loopback hosts so a local smoke-test server can be used without making
 * the release configuration insecure.
 */
export const validateServiceUrl = (
  name: string,
  value: string | undefined | null,
  fallback: string
): ServiceUrlValidation => {
  const configured = value?.trim();
  if (!configured) {
    return { ok: true, resolved: fallback };
  }

  const resolved = normalizeServiceUrl(configured);
  if (!resolved) {
    return {
      ok: false,
      resolved: null,
      reason: `${name} is not a valid absolute http(s) URL: ${JSON.stringify(configured)}`,
    };
  }

  const { protocol, hostname } = new URL(resolved);
  if (protocol !== "https:" && !isLoopbackHostname(hostname)) {
    return {
      ok: false,
      resolved,
      reason: `${name} must use https outside loopback: ${resolved}`,
    };
  }

  return { ok: true, resolved };
};
