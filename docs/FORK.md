# Fork notes — Hydra More Integrations

This is a fork of [hydralauncher/hydra](https://github.com/hydralauncher/hydra) (MIT).
It must never be mistaken for an official Hydra build, and an official build must
never replace it.

## Identity

| Field          | Value                                                  | Why                                                                                        |
| -------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| appId          | `gg.hydra.moreintegrations`                            | Independent install/uninstall identity; no NSIS or registry collision with official Hydra. |
| productName    | `Hydra More Integrations`                              | Distinct shortcuts, uninstall entry and window identity.                                   |
| Update feed    | `kidseib/hydra-more-integrations`, channel `mi-stable` | Official Hydra releases are never offered as updates.                                      |
| Version scheme | `<upstream>-mi.<n>` e.g. `4.4.2-mi.1`                  | Ordered: fork builds sort after their upstream base.                                       |
| Protocol       | `hydralauncher://` (unchanged)                         | Deep links, shortcuts and existing user links keep working.                                |

`src/main/branding.ts` is the single source of truth. `src/main/update-policy.ts`
refuses any candidate version that does not match the fork scheme, so even a
misconfigured feed cannot install an upstream binary.

## Profile handling

`src/main/profile-migration.ts` resolves the profile in this order:

1. `MI_PROFILE_DIR` (absolute path) — explicit override.
2. Portable root (`Hydra-Portable-Data` beside the executable / AppImage).
3. `MAIN_VITE_USER_DATA_PATH` — development only.
4. Existing fork profile at `%APPDATA%/HydraMoreIntegrations`.
5. An existing profile created by another Hydra build — **adopted in place**.
6. Fresh profile at `%APPDATA%/HydraMoreIntegrations`.

Adoption is zero-copy on purpose: copying a LevelDB that another instance may
still have open can tear the database. Ownership is recorded in
`.hydra-mi-profile.json` (no user data, no secrets). The original directory is
never deleted or modified.

`MI_PROFILE_MODE=separate` starts a clean profile and ignores existing ones.

If the chosen directory is not writable (mounted AppImage, `Program Files`,
read-only USB), the launcher falls back to the per-user directory and logs the
reason instead of crashing before a window exists.

## Portable builds

- Data lives in `Hydra-Portable-Data` beside the executable (or AppImage).
- Updates are **not** self-installed: replace the file. The updater is disabled
  for portable/AppImage builds (`isPortableBuild`).
- A portable profile inside a cloud-sync folder (OneDrive/Dropbox/Drive) is a
  corruption risk; a warning is planned (see `docs/BACKLOG.md`).

## Custom seams (do not lose these in a merge)

`yarn check:seams` verifies every registration point this fork depends on:

- `src/main/branding.ts` — appId, feed, version scheme.
- `src/main/constants.ts` — profile resolution, writability fallback.
- `src/main/index.ts` — `setFeedURL(getUpdateFeed())`, `setAppUserModelId(BRAND.appId)`.
- `src/main/services/update-manager.ts` — `decideUpdate` gate.
- `src/main/events/guards/assert-trusted-renderer.ts` — shared IPC trust guard.
- `src/main/events/library/itch-library.ts` — itch import/launch IPC.
- `src/preload/index.ts`, `src/renderer/src/declaration.d.ts` — bridge + types.
- `electron-builder.yml` — `kidseib/hydra-more-integrations` publish target.

CI fails if a seam disappears, which is how upstream merges stay safe.

## Rules

1. Keep edits to upstream files to a single registration line where possible.
2. Never reuse the upstream appId or publish target.
3. Never remove a working upstream feature to simplify a change.
4. Never force-push `main` or a release branch.
5. Document every intentional divergence in `docs/UPSTREAM_SYNC.md`.
