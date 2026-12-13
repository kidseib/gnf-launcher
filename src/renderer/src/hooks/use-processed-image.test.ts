import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_CACHED_PROCESSED_IMAGES,
  readProcessedImage,
  rememberProcessedImage,
} from "./processed-image-cache.js";

const key = (index: number) => `120x180:https://cdn.example/cover-${index}.jpg`;

describe("processed image cache", () => {
  it("keeps the cache within its limit", () => {
    for (let index = 0; index < MAX_CACHED_PROCESSED_IMAGES + 50; index++) {
      rememberProcessedImage(key(index), `local:/cache/${index}.webp`);
    }

    assert.equal(readProcessedImage(key(0)), undefined);
    assert.equal(
      readProcessedImage(key(MAX_CACHED_PROCESSED_IMAGES + 49)),
      `local:/cache/${MAX_CACHED_PROCESSED_IMAGES + 49}.webp`
    );
  });

  it("keeps a recently used entry when older ones are evicted", () => {
    for (let index = 0; index < MAX_CACHED_PROCESSED_IMAGES; index++) {
      rememberProcessedImage(key(2000 + index), `local:/cache/${index}.webp`);
    }

    // A read moves the first entry to the back of the eviction order.
    assert.equal(readProcessedImage(key(2000)), "local:/cache/0.webp");

    rememberProcessedImage(key(9999), "local:/cache/new.webp");

    assert.equal(readProcessedImage(key(2000)), "local:/cache/0.webp");
    assert.equal(readProcessedImage(key(2001)), undefined);
    assert.equal(readProcessedImage(key(9999)), "local:/cache/new.webp");
  });
});
