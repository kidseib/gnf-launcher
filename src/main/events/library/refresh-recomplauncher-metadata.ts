import { gamesSublevel } from "@main/level";
import {
  fetchRecompCatalogue,
  recompCatalogueKeyForObjectId,
} from "@main/services/recomplauncher";
import {
  mergeRecompCatalogueEntry,
  recompMetadataChanged,
} from "@main/services/recomplauncher/recomplauncher-metadata";
import { logger } from "@main/services/logger";
import { WindowManager } from "@main/services/window-manager";

import { registerEvent } from "../register-event";
import { assertTrustedRendererSender } from "../guards/assert-trusted-renderer";

/**
 * "Update art" for RecompLauncher games.
 *
 * Detection and import both enrich the games they touch, but a game imported
 * through the plugin path, imported while the catalogue was down, or imported
 * by an older build can still be sitting in the library with no cover. This
 * pass walks every RecompLauncher record in the library, fills whatever the
 * catalogue can fill and writes back only records that actually changed.
 *
 * Safe to run repeatedly: user-chosen art and metadata are never replaced, and
 * a second run writes nothing.
 */
const refreshRecompLauncherMetadata = async (
  event: Electron.IpcMainInvokeEvent
) => {
  assertTrustedRendererSender(event, {
    errorMessage: "recomplauncher-ipc-untrusted",
  });

  const catalogue = await fetchRecompCatalogue();
  if (catalogue.size === 0) {
    throw new Error(
      "The RecompLauncher catalogue could not be reached. Check the connection and try again."
    );
  }

  let scanned = 0;
  let updated = 0;
  let failed = 0;

  // `.all()` materialises the records before any write, so updating inside the
  // loop cannot disturb the iterator.
  for (const [key, game] of await gamesSublevel.iterator().all()) {
    if (game.shop !== "custom" || game.isDeleted) continue;
    const catalogueId = recompCatalogueKeyForObjectId(game.objectId);
    if (!catalogueId) continue;
    scanned += 1;

    const entry = catalogue.get(`recomplauncher-${catalogueId}`);
    if (!entry) continue;

    const next = mergeRecompCatalogueEntry(game, entry);
    if (!recompMetadataChanged(game, next)) continue;

    try {
      await gamesSublevel.put(key, next);
      updated += 1;
    } catch (error) {
      // One record that cannot be written must not abort the whole refresh.
      failed += 1;
      logger.error(`[recomplauncher] could not update ${key}`, error);
    }
  }

  if (updated > 0) {
    WindowManager.sendToAppWindows("on-library-batch-complete");
  }
  logger.info(
    `[recomplauncher] metadata refresh: ${updated} of ${scanned} games updated, ${failed} failed`
  );

  return { scanned, updated, failed };
};

registerEvent("refreshRecompLauncherMetadata", refreshRecompLauncherMetadata);
