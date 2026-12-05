export const GOG_PLUGIN_ID = "gg.gamesnotfound.gog";
export const GOG_PROVIDER_ID = "gg.gamesnotfound.gog.library";
/** SDK 3 custom-shop providers namespace their library keys this way. */
export const GOG_LIBRARY_PREFIX = `${GOG_PLUGIN_ID}_${GOG_PROVIDER_ID}_`;

/** Returns GOG's numeric product id, or null for another provider's key. */
export const gogProductIdFromLibraryKey = (
  libraryObjectId: string
): string | null => {
  if (!libraryObjectId.startsWith(GOG_LIBRARY_PREFIX)) return null;
  const productId = libraryObjectId.slice(GOG_LIBRARY_PREFIX.length);
  return /^[1-9]\d{0,19}$/.test(productId) ? productId : null;
};
