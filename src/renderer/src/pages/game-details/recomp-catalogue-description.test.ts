import assert from "node:assert/strict";
import test from "node:test";

import {
  fetchRecompCatalogueDescription,
  recompCatalogueIdForGame,
} from "./recomp-catalogue-description.js";

const json =
  (body: unknown, status = 200) =>
  async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

test("only recomplauncher library ids map to a catalogue id", () => {
  assert.equal(
    recompCatalogueIdForGame({
      shop: "custom",
      objectId: "recomplauncher-zelda64recomp",
    }),
    "zelda64recomp"
  );
  assert.equal(
    recompCatalogueIdForGame({ shop: "custom", objectId: "recomplauncher-" }),
    null
  );
  assert.equal(
    recompCatalogueIdForGame({ shop: "custom", objectId: "itch-123" }),
    null
  );
  assert.equal(
    recompCatalogueIdForGame({ shop: "steam", objectId: "steam-1" }),
    null
  );
});

test("the blurb comes from the matching catalogue app", async () => {
  const blurb = await fetchRecompCatalogueDescription(
    "zelda64recomp",
    json({
      apps: [
        { id: "other", blurb: "Other game" },
        { id: "zelda64recomp", blurb: "  Native Majora's Mask.  " },
      ],
    }) as unknown as typeof fetch
  );
  assert.equal(blurb, "Native Majora's Mask.");
});

test("a missing app, a bad response or a network error is just no blurb", async () => {
  assert.equal(
    await fetchRecompCatalogueDescription(
      "missing",
      json({ apps: [{ id: "x", blurb: "y" }] }) as unknown as typeof fetch
    ),
    null
  );
  assert.equal(
    await fetchRecompCatalogueDescription(
      "zelda64recomp",
      json({}, 500) as unknown as typeof fetch
    ),
    null
  );
  assert.equal(
    await fetchRecompCatalogueDescription("zelda64recomp", (() => {
      throw new Error("offline");
    }) as unknown as typeof fetch),
    null
  );
});
