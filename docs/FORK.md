# Fork notes — GNF Launcher

This is a fork of [hydralauncher/hydra](https://github.com/hydralauncher/hydra) (MIT).
It must never be mistaken for an official Hydra build, and an official build must
never replace it.

## Identity

| Field           | Value                                             | Why                                                                                                                                 |
| --------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| appId           | `gg.hydra.moreintegrations`                       | Stable install/uninstall identity inherited from the pre-GNF fork; keeps installer updates in place.                                |
| productName     | `GNF Launcher`                                    | Distinct shortcuts, uninstall entry, window and taskbar identity.                                                                   |
| Update feed     | `kidseib/hydra-more-integrations`, channel `beta` | Standard electron-updater prerelease channel; stable builds move to `latest`. Official Hydra releases are never offered as updates. |
| Version scheme  | GNF semantic versions, starting at `1.0.0-beta.1` | Independent product line; Hydra upstream is tracked separately.                                                                     |
| Legacy versions | `<upstream>-mi.<n>` e.g. `4.4.2-mi.19`            | Still understood, ordered below every GNF version for the one-time upgrade.                                                         |
| Protocol        | `hydralauncher://` (unchanged)                    | Deep links, shortcuts and existing user links keep working.                                                                         |

`src/main/branding.ts` is the single source of truth. `src/main/update-policy.ts`
refuses any candidate version that does not match the fork scheme, so even a
misconfigured feed cannot install an upstream binary.

## Profile handling

`src/main/profile-migration.ts` resolves the profile in this order:

1. `GNF_PROFILE_DIR` (or the legacy `MI_PROFILE_DIR`) — explicit override.
2. Portable root (`GNF-Portable-Data`, or an existing `Hydra-Portable-Data`,
   beside the executable / AppImage).
3. `MAIN_VITE_USER_DATA_PATH` — development only.
4. Existing GNF profile at `%APPDATA%/GNFLauncher`.
5. An existing pre-GNF fork profile at `%APPDATA%/HydraMoreIntegrations`, or a
   profile created by another Hydra build — **adopted in place**.
6. Fresh profile at `%APPDATA%/GNFLauncher`.

Adoption is zero-copy on purpose: copying a LevelDB that another instance may
still have open can tear the database. Ownership is recorded in
`.hydra-mi-profile.json` (no user data, no secrets). The original directory is
never deleted or modified.

`GNF_PROFILE_MODE=separate` (or the legacy `MI_PROFILE_MODE=separate`) starts a
clean profile and ignores existing ones.

If the chosen directory is not writable (mounted AppImage, `Program Files`,
read-only USB), the launcher falls back to the per-user directory and logs the
reason instead of crashing before a window exists.

## Release channels and tags

The beta line publishes with electron-builder channel `beta` and the GitHub tag
`v1.0.0-beta.1` (a plain SemVer tag, so electron-updater resolves the prerelease
channel). `scripts/check-release-channel.mjs` fails packaging if the version and
`electron-builder.yml` disagree.

When releasing the first stable GNF version:

1. Change `publish.channel` to `latest` in `electron-builder.yml`.
2. Tag it `v1.0.0` (no prerelease suffix).
3. Keep the updater policy as-is: a stable GNF installation uses `latest`, a
   beta installation keeps `beta` and falls back to `latest.yml`.

The workflows derive the YAML names from the package version, so a stable build
uploads `latest.yml`/`latest-linux.yml` instead of the beta files.

### Legacy bridge

Installations still on `4.4.2-mi.N` carry the `mi-stable` channel, look for
`mi-stable.yml`, and only select a release whose tag's first prerelease is
`mi-stable`. Before publishing the first GNF beta, publish a bridge from a
branch based on the GNF code with:

1. `package.json` version `4.4.2-mi.20` (the version the old policy accepts).
2. `publish.channel: mi-stable` in `electron-builder.yml`, so the release
   carries `mi-stable.yml` and `mi-stable-linux.yml`.
3. Tag `v4.4.2-mi-stable.20` (the tag selects the release; a plain
   `v4.4.2-mi.20` tag is skipped by the old client).

The tag and advertised version intentionally differ: the tag's first
prerelease selects the release, while the version inside `mi-stable.yml`
passes the old `-mi.N` policy. `scripts/release-metadata.mjs` owns that
mapping and `scripts/check-release-channel.mjs` asserts the channel. The
bridge contains the GNF update policy, so its next check switches to the
`beta` channel and offers `v1.0.0-beta.1`. Always publish the bridge before
advertising the GNF beta to existing users.

## Portable builds

- Data lives in `GNF-Portable-Data` beside the executable (or AppImage). An
  existing `Hydra-Portable-Data` is adopted in place.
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
