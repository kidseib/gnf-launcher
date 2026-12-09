/** These IDs link the shipped migration seed and the repository package. */
export const RECOMP_PLUGIN_ID = "gg.gamesnotfound.recomplauncher";
export const RECOMP_PROVIDER_ID = "gg.gamesnotfound.recomplauncher.library";

/** Both the legacy import and SDK 3 custom-provider identities are persisted. */
export const recompCatalogueKeyForObjectId = (
  objectId: string
): string | null => {
  const pluginPrefix = `${RECOMP_PLUGIN_ID}_${RECOMP_PROVIDER_ID}_`;
  const legacy = objectId.startsWith(pluginPrefix)
    ? objectId.slice(pluginPrefix.length)
    : objectId;
  const prefix = "recomplauncher-";
  if (!legacy.startsWith(prefix)) return null;
  const id = legacy.slice(prefix.length);
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(id) ? id : null;
};
