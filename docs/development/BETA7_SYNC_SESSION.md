# Beta.7 GNF Sync — session log

> **Signing update:** the permanent rotation key was configured later on
> 2026-12-05. GNF Sync 1.0.0 is signed by
> `gg.gamesnotfound.extensions.2026`; see
> [`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md). The unsigned and
> test-key statements below describe the earlier session only.

Working branch: `gnf-sync-beta7` (from `development` @ 8050a80d9).

Checkpoint discipline: commit and push every 5–10 minutes so an unexpected
sandbox deletion cannot lose unpublished work.

## Checkpoints

| #   | Commit | Summary                                          |
| --- | ------ | ------------------------------------------------ |
| 0   | (this) | Session start; branch created from `development` |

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

### Checkpoint 2 — capability bridge, lifecycle, real-file tests

- `hydra.saves` bridge in `plugin-bootstrap.ts`: status, overview, list,
  backup/restore/delete, per-game enable/pull, per-game settings, folder
  suggestions and folder selection.
- `plugin-service.ts`: `refreshSaveSyncActivation()` chooses exactly one save
  provider (GNF Sync wins), activates/deactivates the config store, migrates
  legacy state once, and runs on initialize/install/uninstall/enable/rollback.
  `assertSaveCapability` enforces SDK 4, `saves:manage` and active ownership.
- `automatic-sync.ts` now uses `shouldKeepHydraAutomaticSyncPaused`, so a
  disabled or removed plugin keeps Hydra Cloud paused instead of silently
  resuming.
- Tests: `saves-manifest.test.ts` (8), `save-sync/engine.test.ts` (3, real
  files across two isolated profiles), `save-sync/config.test.ts` (3,
  migration + retirement). 58 save-sync/plugin tests pass; node + web
  typecheck clean.

### Checkpoint 3 — save hooks (saves:hooks)

- `hydra.registerSaveProvider({ id, hooks })` in the bootstrap; the host
  rejects undeclared hooks and requires every manifest-declared hook to be
  registered before `ready`.
- `plugin-host.ts` validates hooks against `manifest.saveProvider.hooks` and
  runs them over a new `save-hook` message; `plugin-host-client.ts` adds
  `invokeSaveHook`.
- `plugin-service.invokeSaveHook` only runs for the active provider, and
  `free-save-sync` consults a hook runner before its built-in pre-launch pull
  and post-exit backup. A declared hook owns the decision, so a failing hook
  never falls back to a second manager.
- Host runtime tests cover a successful hook and an undeclared hook. 61
  targeted tests pass; typecheck clean.

### Checkpoint 4 — manifest-driven per-game settings in the save panel

- `FreeSaveSyncOverview` carries `perGameSettings` and `gameSettings` when a
  plugin owns saves; the IPC overview merges the active provider schema.
- New `setFreeSaveSyncPluginSettings` IPC normalizes values against the
  manifest before storing them, and the game save panel renders extra
  manifest-declared selects (conflict policy) generically.
- The panel warns when the legacy path is retired but no plugin is active.
- Extension repo `kidseib/gnf-extensions` branch `beta7/gnf-sync-provider`
  (commit `cd0c3b6b`) adds `source/sync-provider` and 8 passing tests. It is
  staged only, not in any index, and still requires the publisher key.

### Checkpoint 5 — uninstall keeps settings; toggles drive plugin policy

- `SaveSyncPluginConfig.providerSettings` stores global GNF Sync settings
  outside the plugin storage. Uninstall copies them there before removing the
  plugin; activation restores them only when the plugin has no stored settings.
- Per-game `enabled` / `pullBeforeLaunch` toggles now write both the legacy
  fields and the manifest `settings` object, and `getGameConfig` prefers the
  plugin values. The UI toggle and the save hook can no longer disagree.
- Tests: 88 pass across plugin, save-sync and shared-plugin suites, including
  a reload test for preserved provider settings.

### Checkpoint 6 — conflict guard, safety pruning, real lifecycle test

- Overview now reports `localChangedSinceBackup`, computed from the snapshot
  manifest, so a provider can detect local progress that is not in a snapshot.
- The sync provider refuses automatic pulls when local saves changed, even
  under `conflictPolicy: "pull"`; `keep-local` first writes a safety copy.
- Snapshot pruning skips `safety: true` copies, so restore recovery points are
  never deleted automatically.
- Added a signed-package lifecycle test: install → schema → per-game settings
  → disable → enable → uninstall, asserting settings are preserved.
- Manifest was validated with the launcher's SDK 4 parser (`sdkVersion: 4`,
  `saveProvider`, `perGameSettings` all accepted).
- Verification: full suite **3162 tests / 3140 pass / 0 fail / 22 skipped**;
  extensions **20/20**; node and web typecheck clean; Prettier clean.

### Checkpoint 7 — per-game authority and retirement guard

- `migrateLegacy` now writes the migrated toggles into both the legacy record
  and `settings`, so a migrated game behaves the same in the plugin hook and
  the launcher UI.
- The provider requires the per-game opt-in even when the global switch is on.
  Turning on a game in the game panel also arms the provider's global switch;
  installing the plugin still enables nothing.
- The retirement guard is applied to legacy open/close cloud sync as well as
  v2 automatic sync, so disabling or removing the plugin cannot silently
  resume Hydra Cloud for a game the plugin owned.
- Rclone mount folders (`~/rclone`, `~/mnt`) are offered on Linux/macOS when
  they already exist. No rclone binary is invoked and no remote is configured
  by the launcher.
- Formatting drift in five Beta.7 files was cleared.
- Verification: full suite **3164 tests / 3142 pass / 0 fail / 22 skipped**;
  extensions **21/21**; node+web typecheck clean; Prettier clean.
- The provider now receives the effective per-game policy, including a
  migrated legacy opt-in, instead of an empty settings object.
- Save hooks and the per-game schema are rechecked against their declared
  `saves:hooks` / `ui:settings-panel` permissions at runtime, not only when the
  manifest is parsed.
- The `hydra.saves` bootstrap now wraps `overview`, `listBackups` and
  `gameSettings.get` as `{ game }`, matching the IPC handlers. Before this, the
  plugin's own core calls failed validation with `plugin/saves-invalid-game`.
- The plugin bridge now forwards `createBackup(game, label, options)` and the
  `allowWhileRunning` flag, so a post-exit snapshot still succeeds if the
  running-state marker has not cleared yet.
- Existing local saves with no snapshot timestamp count as a conflict. A pull
  never overwrites unsnapshotted progress, even under the `pull` policy.
- A successful restore (manual or pre-launch) resets `freeSaveSyncLastAt`, so
  the freshly restored files are not reported as new local changes.
- A failed local-save scan is treated as a conflict, not as "no changes", so a
  transient Ludusavi or filesystem error cannot trigger an automatic pull.
- Provider hooks are only invoked for games whose effective launcher policy is
  enabled. A game still on Hydra Cloud is never handed to the plugin, and a
  plugin-disabled game cannot suppress Hydra's automatic path.
- Migration keeps an existing legacy opt-in working: if any game was enabled
  under the old manager and the provider has no stored global choice yet, the
  provider master switch is armed once. A fresh install with no enabled games
  stays off.
- Remote commits: launcher `804db6de` (plus docs follow-ups), extensions
  `16defb70f`. No tag, release or stable-branch change.

### Checkpoint 8 — provider installs, close-once and safety bridge

- RecompLauncher 1.0.3 declares install/update jobs; the host downloads into the
  existing install folder, verifies size and SHA-256, extracts with 7-Zip and
  reports byte progress. Paused jobs pause the download instead of failing it.
- The post-exit path is claimed once per session token and once per game inside
  a 10-second watcher overlap, covering process, emulator and Recompilation
  observers with different token spaces.
- Legacy migration returns success; activation keeps the legacy manager
  authoritative when the library cannot be enumerated, so retirement is not
  persisted without migrated per-game choices.
- `hydra.saves.createBackup` forwards `safety`; GNF Sync marks every pre-pull
  recovery snapshot as safety, so pruning and remote selection skip it.
- `test:sync` now includes config and close-gate suites. Verification:
  `test:sync` 43/43; extensions provider tests 10/10; node+web typecheck clean;
  Prettier clean. Launcher `dd2e10ea5`, extensions `006a58c4a`. Signing remains
  blocked; no packaged GUI or live account run.

### Checkpoint 9 — single-flight close path and full CI green

- A close claim is held for the whole provider or built-in backup, so a second
  watcher for the same game cannot start another backup even after the overlap
  window. The claim is released in `finally`.
- Hydra API seam stubs now export the Hydra Services symbols used by the gated
  official-services facade, fixing 14 full-suite failures.
- Verification at launcher `b90fcd7c1`: Fork CI success (typecheck, 3,175 unit
  tests, seams, real-file sync E2E); Build success on Ubuntu and Windows,
  regular and production. Extensions `006a58c4a`, 23/23 provider tests.
  Signing remains blocked; no packaged GUI or live account run.

### Checkpoint 10 — real two-profile pulls, path remap and restore compatibility

Three defects surfaced while exercising the packaged AppImage between two
isolated profiles sharing one Syncthing-style folder:

- A fresh machine has no local saves, so the pre-pull safety snapshot failed
  with `save-sync/no-saves` and the hook aborted before restoring. The provider
  now skips only that expected error and continues; any other backup failure
  still aborts the pull. Extension `6315898` and its test cover the case.
- Bundled Ludusavi 0.29 accepts `--wine-prefix` for `backup` but not `restore`,
  so every restore failed with "unexpected argument". The restore command no
  longer passes the flag (`9991c23ee`).
- Ludusavi records absolute source paths in its backup mapping. Restoring a
  snapshot taken on PC A while running on PC B wrote into PC A's folder. Each
  snapshot now records the custom save root, and restore copies that subtree
  into this machine's configured custom path, rejecting paths outside the
  recorded drive tree (`db3cf3e22`). The drive mapping is parsed from the
  recorded string rather than the host path module, so a Windows snapshot can
  restore on Linux or macOS and the reverse.

Validation on the rebuilt AppImage (`db3cf3e22`):

| Check                        | Result                                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| PC A first backup            | one snapshot `2026-12-05T04-35-25-169Z`, metadata includes `customSavePath=/tmp/gnf-pc-a-save`                               |
| PC B fresh-machine pull      | restored `A-original` then the game wrote `B-change`; no safety snapshot because B had no local saves                        |
| PC A pulls PC B snapshot     | restored B content into `/tmp/gnf-pc-a-save`, wrote `Before GNF Sync pull` and `Before restore` safety snapshots             |
| Cross-machine manual restore | PC B snapshot `2026-12-05T04-35-59-647Z` restored byte-for-byte to PC A's path                                               |
| Conflict detection           | PC B had newer local progress and a newer PC A snapshot: automatic pull was refused, local file kept, no new safety snapshot |
| Plugin unit tests            | 11/11                                                                                                                        |
| `npm run test:sync`          | 47/47                                                                                                                        |
| Full suite                   | **3177 tests / 3163 pass / 0 fail / 14 skipped**                                                                             |
| CI Fork CI `47479879503`     | typecheck, unit tests, seams and GNF Sync E2E success                                                                        |
| `typecheck:node`             | 0                                                                                                                            |
| Linux packages               | AppImage, deb, snap and rpm built; AppImage SHA-256 `2d5da97ba79cb12b392fef08996c0c499698327e25e3239f254260a76977b05c`       |
| Fresh install                | `trust=verified` (test key), plugin enabled, global sync `false`, per-game sync `false`                                      |
| Uninstall/reinstall          | only GNF Sync removed; bundled providers stayed; global/per-game settings and all snapshots restored                         |

The provider still creates two safety snapshots for one automatic pull: one
from the provider policy and one from the engine's restore guard. Both are
protected from pruning; deduplicating them is a follow-up, not a correctness
blocker.

Screenshots and raw JSON are in `/tmp/two-*-fix5.json`; they are test artifacts,
not repository content.

Final remote verification for this checkpoint: Fork CI
[`47483840021`](https://github.com/kidseib/gnf-launcher/actions/runs/47483840021)
passed typecheck, the full unit suite, seams and the GNF Sync real-file E2E;
Build [`47483840034`](https://github.com/kidseib/gnf-launcher/actions/runs/47483840034)
passed regular and production builds on Ubuntu and Windows. These runs cover
the cross-platform drive-mapping fix in `85d3f148b`. The artifact-only signing
workflow [`47481508278`](https://github.com/kidseib/gnf-launcher/actions/runs/47481508278)
again produced only the unsigned staging archive because the official key is
unset: `gnf-sync-provider-1.0.0.unsigned.zip`, SHA-256
`e1477300a6d8cc1cef6f02b7bcd7b7acc3d2ba928508255fb95377667ba586be`.

## Final Linux package set

Built from `85d3f148b` after the cross-platform drive-mapping fix:

| Package  | SHA-256                                                            |
| -------- | ------------------------------------------------------------------ |
| AppImage | `22bf3f1a34fdf80bbbeb24300f24a483428759fad2efa7e8f95270be9e2a680d` |
| deb      | `cfacd7a841aae449d9469cdc7db63953f61c27afbc9b620d351326c2121ef177` |
| snap     | `88b4a04e80cc7f9f2f8c9bf629f4a0b3ed3d190bd31fe0172a65de202fbfcfaa` |
| rpm      | `bbbccbe69062986424905a963e722b2d4a98fb5291ae5956566f2b52b9616d0f` |

The packaged runtime smoke reached the Home checks but its remote artwork and
Catalogue checks timed out in this network environment. The earlier
`db3cf3e22` package completed the same smoke at 13/13. This is recorded as an
environment-sensitive smoke result, not a GNF Sync regression.
