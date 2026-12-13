import { useEffect, useState } from "react";
import {
  readProcessedImage,
  rememberProcessedImage,
} from "./processed-image-cache";

export interface ProcessedImageSize {
  width: number;
  height: number;
}

const MAX_CONCURRENT_REQUESTS = 4;

const inFlightRequests = new Map<string, Promise<string>>();
const pendingQueue: (() => void)[] = [];

let activeRequests = 0;

const releaseSlot = () => {
  activeRequests -= 1;

  const next = pendingQueue.shift();
  if (next) next();
};

const acquireSlot = () => {
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests += 1;
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    pendingQueue.push(() => {
      activeRequests += 1;
      resolve();
    });
  });
};

const getCacheKey = (imageUrl: string, size: ProcessedImageSize) =>
  `${size.width}x${size.height}:${imageUrl}`;

const isRemoteImageUrl = (imageUrl: string) =>
  imageUrl.startsWith("http://") || imageUrl.startsWith("https://");

const requestProcessedImage = (imageUrl: string, size: ProcessedImageSize) => {
  const cacheKey = getCacheKey(imageUrl, size);

  const cached = readProcessedImage(cacheKey);
  if (cached) return Promise.resolve(cached);

  const inFlight = inFlightRequests.get(cacheKey);
  if (inFlight !== undefined) return inFlight;

  const request = acquireSlot()
    .then(() =>
      window.electron
        .getProcessedImage(imageUrl, {
          width: size.width,
          height: size.height,
          preserveAnimation: true,
        })
        .catch(() => imageUrl)
        .finally(releaseSlot)
    )
    .then((processedImageUrl) => {
      const resolved = processedImageUrl ?? imageUrl;
      rememberProcessedImage(cacheKey, resolved);
      inFlightRequests.delete(cacheKey);
      return resolved;
    });

  inFlightRequests.set(cacheKey, request);
  return request;
};

export function useProcessedImage(
  imageUrl: string | null | undefined,
  size: ProcessedImageSize
) {
  const { width, height } = size;

  const [processedImageUrl, setProcessedImageUrl] = useState<string | null>(
    () =>
      imageUrl
        ? (readProcessedImage(getCacheKey(imageUrl, size)) ?? imageUrl)
        : null
  );

  useEffect(() => {
    if (!imageUrl) {
      setProcessedImageUrl(null);
      return;
    }

    if (
      !isRemoteImageUrl(imageUrl) ||
      typeof window.electron?.getProcessedImage !== "function"
    ) {
      setProcessedImageUrl(imageUrl);
      return;
    }

    let cancelled = false;

    setProcessedImageUrl(
      readProcessedImage(getCacheKey(imageUrl, { width, height })) ?? imageUrl
    );

    requestProcessedImage(imageUrl, { width, height }).then((resolved) => {
      if (cancelled) return;
      setProcessedImageUrl(resolved);
    });

    return () => {
      cancelled = true;
    };
  }, [imageUrl, width, height]);

  return processedImageUrl;
}
