# Beta.7 GNF Sync — session log

Working branch: `gnf-sync-beta7` (from `development` @ 8050a80d9).

Checkpoint discipline: commit and push every 5–10 minutes so an unexpected
sandbox deletion cannot lose unpublished work.

## Checkpoints

| # | Commit | Summary |
| - | ------ | ------- |
| 0 | (this) | Session start; branch created from `development` |

### Checkpoint 1 — SDK 4 contract + backend-agnostic engine

- `src/shared/plugins/types.ts`: `PLUGIN_SDK_VERSION = 4`, `saves:manage` /
  `saves:hooks` permissions, `PluginSaveProviderManifest` (`backend`, `hooks`,
  `perGameSettings`) on `PluginManifest.saveProvider`.
- `src/shared/plugins/manifest.ts`: validates the save provider, SDK gate,
  duplicate hooks, per-game setting schema and permission coupling.
- New `src/main/services/save-sync/`: `backend.ts` (folder backend),
  `snapshot-store.ts` (validated layout/metadata), `engine.ts`
  (backend-agnostic capture/restore/delete/conflict detection via a
  `SaveSyncTransfer` seam), `config.ts` (persisted plugin config, activation,
  legacy migration, retirement guard).
- `free-save-sync.ts` now delegates to the engine, reads plugin config in
  plugin mode, and exposes `shouldKeepHydraAutomaticSyncPaused` for the
  retirement guard.
- Typecheck clean; 27 targeted tests pass.
