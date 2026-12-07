declare const __GNF_SAVE_SYNC__: boolean | undefined;

/**
 * Build-time shipping switch. `GNF_SAVE_SYNC=0` compiles the feature out of a
 * release: no Settings entry, no game Options category, no IPC handlers and no
 * automatic snapshot hooks. Development and ordinary builds keep it enabled.
 */
export const SAVE_SYNC_SHIPPED =
  typeof __GNF_SAVE_SYNC__ === "undefined" ? true : __GNF_SAVE_SYNC__;
