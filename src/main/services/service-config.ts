import {
  DEFAULT_SERVICE_ENDPOINTS,
  resolveOptionalServiceUrl,
  resolveServiceUrl,
} from "../../shared/service-endpoints";

/**
 * Resolved once at build time. Empty or malformed env values fall back to the
 * verified public origins instead of producing `undefined/path` requests.
 */
export const SERVICE_CONFIG = {
  apiUrl: resolveServiceUrl(
    import.meta.env?.MAIN_VITE_API_URL,
    DEFAULT_SERVICE_ENDPOINTS.api
  ),
  authUrl: resolveServiceUrl(
    import.meta.env?.MAIN_VITE_AUTH_URL,
    DEFAULT_SERVICE_ENDPOINTS.auth
  ),
  checkoutUrl: resolveServiceUrl(
    import.meta.env?.MAIN_VITE_CHECKOUT_URL,
    DEFAULT_SERVICE_ENDPOINTS.checkout
  ),
  externalResourcesUrl: resolveServiceUrl(
    import.meta.env?.MAIN_VITE_EXTERNAL_RESOURCES_URL,
    DEFAULT_SERVICE_ENDPOINTS.externalResources
  ),
  // Present in upstream build configuration but not consumed by 4.4.2.
  nimbusApiUrl: resolveOptionalServiceUrl(
    import.meta.env?.MAIN_VITE_NIMBUS_API_URL
  ),
} as const;

export const getServiceConfigurationReport = () => ({
  apiUrl: SERVICE_CONFIG.apiUrl,
  authUrl: SERVICE_CONFIG.authUrl,
  checkoutUrl: SERVICE_CONFIG.checkoutUrl,
  externalResourcesUrl: SERVICE_CONFIG.externalResourcesUrl,
  nimbusApiUrl: SERVICE_CONFIG.nimbusApiUrl ?? "not configured",
  // Deliberately empty for the fork: the renderer is packaged locally, not
  // loaded from an upstream release host.
  launcherSubdomain:
    import.meta.env?.MAIN_VITE_LAUNCHER_SUBDOMAIN || "local renderer",
});
