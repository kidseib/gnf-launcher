# Beta.7 — GNF Sync plugin session log

**Started:** 2026-12-04 (session 2)
**Branch:** `beta7/gnf-sync-plugin` (short-lived, from `development` `8050a80d9`)
**Base restored from:** `origin/development` `8050a80d9`

Prior sessions lost unpublished work to sandbox deletion. This log exists so
every increment is recoverable from the remote even if the sandbox disappears.

## Baseline (verified at session start)

- `yarn` lockfile install, typecheck, seams and tests are the required gate.
- GNF Sync currently lives **inside** the launcher: folder-backed snapshot
  engine, pre-launch pull, post-exit snapshot, Hydra Cloud suppression.
- It is **not** an installable `gg.gamesnotfound.sync` plugin yet.

## Plan (incremental, pushed per step)

1. Snapshot engine extracted to a backend-agnostic module with a transport
   interface (folder/Syncthing/cloud-client first, Rclone later).
2. SDK 4 save-provider contract: `saves:manage`, `saves:hooks`,
   `ui:settings-panel`.
3. Capability-scoped `hydra.saves` bridge in the plugin host.
4. Manifest-driven global and per-game settings.
5. Real install/enable/disable/uninstall lifecycle.
6. Pre-launch pull, post-exit backup, conflict detection, safety snapshots,
   recovery.
7. Legacy migration + persisted retirement guard (no silent fallback).
8. Independent plugin source in `kidseib/gnf-extensions`.
9. Two-profile real-file sync tests.

## Progress log

- `session start` — workspace was empty; repository re-cloned, branch created,
  this log added as the first persistence checkpoint.
