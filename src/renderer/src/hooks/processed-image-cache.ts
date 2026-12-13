// Enough for every cover on screen plus a little scroll history. Past this the
// oldest entry is dropped: a miss re-asks the main process, which serves the
// already-processed file from disk, so eviction costs no new conversion.
export const MAX_CACHED_PROCESSED_IMAGES = 500;

const processedImageCache = new Map<string, string>();

// Map keeps insertion order, so the first key is the least recently used.
export const rememberProcessedImage = (cacheKey: string, imagePath: string) => {
  processedImageCache.delete(cacheKey);
  processedImageCache.set(cacheKey, imagePath);

  while (processedImageCache.size > MAX_CACHED_PROCESSED_IMAGES) {
    const oldestKey = processedImageCache.keys().next().value;

    if (oldestKey === undefined) break;

    processedImageCache.delete(oldestKey);
  }
};

export const readProcessedImage = (cacheKey: string) => {
  const cached = processedImageCache.get(cacheKey);

  if (cached === undefined) return undefined;

  // Mark the entry as recently used so it survives the next eviction.
  processedImageCache.delete(cacheKey);
  processedImageCache.set(cacheKey, cached);

  return cached;
};
