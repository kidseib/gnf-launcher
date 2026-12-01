import {
  DEFAULT_SERVICE_ENDPOINTS,
  resolveServiceUrl,
} from "../../../shared/service-endpoints";

export const EXTERNAL_RESOURCES_URL = resolveServiceUrl(
  import.meta.env.RENDERER_VITE_EXTERNAL_RESOURCES_URL,
  DEFAULT_SERVICE_ENDPOINTS.externalResources
);
