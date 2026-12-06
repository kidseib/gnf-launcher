# Beta.7 package validation (2026-12-05)

> **Historical staging evidence.** The current candidate is recorded in
> [`BETA7_CANDIDATE.md`](./BETA7_CANDIDATE.md) and built at `5161a9710`;
> this file describes the earlier `6b7b59532` staging run and its hashes.

> **Signing update:** the permanent rotation key was configured later on
> 2026-12-05. See [`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md)
> for the signed GNF Sync 1.0.0, RecompLauncher 1.0.3 and GOG 0.2.0 artifacts.
> Statements below about the official key being unavailable describe this
> earlier validation run only.

Source: consolidated `development` at
`6b7b5953211474c6a6fdd399f7a6a4380dd31fde`; extensions `main` at
`0e43fd078773bf65ed0b2faf0cccae8e7d53a727`.

These are staging CI artifacts. They are **not a Beta.7 GitHub release** and
nothing was published to stable `main` or an existing release. The packages are
versioned `1.0.0-beta.7`.

## Packages

Build runs:
[Linux](https://github.com/kidseib/gnf-launcher/actions/runs/47496205139),
[Windows](https://github.com/kidseib/gnf-launcher/actions/runs/47496207036).

| Platform             | Artifact                     | Direct artifact link                                                                | SHA-256                                                            |
| -------------------- | ---------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Linux AppImage       | `gnf-launcher-linux-x64`     | <https://github.com/kidseib/gnf-launcher/suites/128434237647/artifacts/15923334245> | `e41c9fe727d66efac4f93b6eddebd29dea8bfe7be20b20a5ce5a643bebfe8e61` |
| Linux DEB            | same artifact                | same                                                                                | `fb49311025444c322bd4a447daa63daf05467ef037ab5140387845371ddff4ec` |
| Linux RPM            | same artifact                | same                                                                                | `d7037bb60507b1fc94a32add1d23bba636a406614accf7b3e91e2fcee40e8c1d` |
| Windows portable EXE | `hydra-windows-x64-portable` | <https://github.com/kidseib/gnf-launcher/suites/128434242582/artifacts/15923167547> | `d0e1430793e94e96225f9d0cf533dbef689fa670a975ba55b254f99cc4a29f4b` |

The builder's own `SHA256SUMS` files match these values. The Linux run completed
with the AppImage, deb and rpm runtime smoke tests; the Windows run completed
with the portable behaviour smoke test. The publish/release jobs were skipped in
both runs.

Artifacts expire after three days. The links require a signed-in GitHub account
with access to the repository. These staging artifacts are the ones to test.

## Packaged Linux smoke test

Command:

```bash
xvfb-run -a node scripts/smoke-packaged-runtime.mjs \
  --app /path/to/squashfs-root/gnf-launcher
```

Result: **13/13 checks passed** against the final consolidated AppImage with
`--disable-dev-shm-usage`:

- signed-out Home renders 12 catalogue cards and artwork;
- the service error is absent;
- catalogue, count, filters and game details render;
- Settings and Big Picture render;
- download-source validation returns its reason;
- the local library loads while signed out;
- no uncaught renderer exceptions.

The runner had a 64 MB `/dev/shm`, and Electron's renderer crashed at the
library check without `--disable-dev-shm-usage`. With that flag the whole run
passed. This is an environment limit, not a product failure; CI runners do not
have the same limit.

## Packaged extension and provider lifecycle

A headless CDP driver launched the same AppImage against a temporary profile and
called the real preload APIs. Results:

| Check                                    | Result                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Bundled plugins on a fresh profile       | `gg.gamesnotfound.gog` 0.2.0, `org.hydra.itch` 1.0.0, `gg.gamesnotfound.recomplauncher` 1.0.2                    |
| GNF Sync install from a local repository | verified against a **local test key**, `publisherKeyId=gg.gamesnotfound.extensions.test`                         |
| GNF Sync install does not enable sync    | plugin enabled, global `enabled=false`, per-game `gameSettings.enabled=false`                                    |
| Provider activation                      | `pluginActive=true`, `managedByPlugin=true`, `legacyRetired=true`, three per-game controls exposed               |
| Disable plugin                           | `pluginActive=false`, `legacyRetired=true`, `enabled=false` — no silent legacy fallback                          |
| Re-enable plugin                         | `pluginActive=true`                                                                                              |
| Per-game setting                         | `setFreeSaveSyncPluginSettings` persisted `enabled=true`, `conflictPolicy=ask`                                   |
| Hydra Services off                       | preference changed; official `hydraApiCall` failed with `Hydra Services is disabled`                             |
| Hydra Services on                        | preference restored; official API available again                                                                |
| Uninstall                                | GNF Sync removed, bundled plugins remain                                                                         |
| Settings across uninstall/reinstall      | per-game settings restored on reinstall                                                                          |
| Official signed package                  | itch.io 1.0.1 installed from the real repository, `trust=verified`, `publisherKeyId=gg.gamesnotfound.extensions` |

The GNF Sync package used a throwaway Ed25519 key generated in `/tmp` and
trusted only inside the temporary profile. It proves the install, signature,
enable/disable, provider activation and uninstall paths. It is **not** the
official publisher signature and must not be distributed. The real publisher
private key remains unavailable; see
[`BETA7_KEY_ROTATION.md`](./BETA7_KEY_ROTATION.md).

## Two-profile GNF Sync run (fix5 AppImage)

The packaged AppImage built from `db3cf3e22` was driven over CDP against two
isolated profiles and one shared folder (`~/Sync/Hydra Save Sync`). The game
save path differed between profiles to exercise path remapping.

| Check                                   | Result                                                                |
| --------------------------------------- | --------------------------------------------------------------------- |
| PC A first snapshot                     | `2026-12-05T04-35-25-169Z`, `customSavePath=/tmp/gnf-pc-a-save`       |
| PC B has no local saves                 | pre-launch pull restored PC A's save; game then appended its own line |
| PC A pulls PC B's newer snapshot        | restore succeeded, both safety snapshots created                      |
| Manual restore of PC B snapshot on PC A | file contents matched the snapshot                                    |
| Local progress plus newer remote        | pull refused, local file retained                                     |
| Plugin tests                            | 11/11                                                                 |
| Launcher `test:sync`                    | 47/47                                                                 |
| Full suite                              | 3177 tests / 3163 pass / 0 fail / 14 skipped                          |
| `typecheck:node`                        | exit 0                                                                |
| Linux packages                          | AppImage, deb, snap and rpm built from `db3cf3e22`                    |
| Fresh install                           | verified with test key; global and per-game sync stayed off           |
| Uninstall then reinstall                | snapshots and global/per-game settings restored                       |

These runs used the local test key for GNF Sync. They do not satisfy the
official publisher-signature requirement.

## Manual acceptance checks

Please run these five checks on the package for your platform:

1. Install or launch the package, open Extensions, and confirm the bundled
   providers and the default repository load without an error.
2. Add a game to the library, open its Save Sync panel, and confirm the GNF Sync
   provider card appears only after the signed GNF Sync package is installed.
3. Toggle Hydra Services off in Settings, confirm official profile and Cloud
   actions report that services are disabled, then toggle it back on.
4. Install a signed provider from the repository, disable it, enable it, and
   uninstall it; confirm the library and other providers keep working.
5. Confirm the Midnight theme, custom CSS, theme editor and official Hydra
   account/achievement screens still work.

## Packaged Windows portable run (2026-12-05, owner PC)

The Beta.7 candidate (`development` @ `6b7b59532`, product `1.0.0-beta.7`) was
downloaded from the Windows CI artifact of run
[`47496207036`](https://github.com/kidseib/gnf-launcher/actions/runs/47496207036)
and executed on the owner's Windows PC. This is the first packaged Windows run on
real hardware. It is automated CDP verification, not a human click-through.

- `sha256sum -c` against the artifact's own `SHA256SUMS.txt`: **OK**
  (`d0e1430793e94e96225f9d0cf533dbef689fa670a975ba55b254f99cc4a29f4b`).
- `node scripts/smoke-packaged-runtime.mjs --app <portable exe>`: **13/13 checks
  passed** — Home cards (12) and Steam artwork, no service error, artwork
  pipeline, Catalogue (219,842 results, 5 filter sections), game details,
  Settings, Big Picture, the download-source reason, the signed-out local
  library, and no uncaught renderer exceptions. The About surface reported
  `v1.0.0-beta.7`.
- `node scripts/verify-windows-portable.mjs --app <portable exe>`: **passed** —
  profile copied beside the exe with the original kept, deep-link registration
  bound to the stable portable executable, registration followed a relocated
  exe, and both cold-start and running-instance deep links were delivered.

Isolation and cleanup: both harnesses ran with `GNF_PORTABLE_NO_IMPORT=1` and a
scratch `MI_PROFILE_DIR`/sandbox. No owner profile was created or read, and the
owner had no prior GNF installation. The runs registered the `hydralauncher://`
protocol under `HKCU\Software\Classes`; that key was removed afterwards, every
spawned launcher process was terminated and the temporary profiles were deleted.

Still unverified on Windows in that run: the official-key signed GNF Sync
package (now produced by the 2026 workflow), live Hydra account/social screens,
provider installs from a live repository, and real two-PC save transport.

## Packaged M3 validation (Windows, 2026-12-05)

Same checksum-verified portable EXE (`d0e14307…a29f4b`), driven over the Chrome
DevTools Protocol with `GNF_PORTABLE_NO_IMPORT=1` and a scratch `MI_PROFILE_DIR`.
The owner's profile, saves and game data were never read or written. **24/24
checks passed.** To repeat it: launch the EXE with
`--remote-debugging-port=<port>`, `MI_PROFILE_DIR=<scratch>`,
`MI_PROFILE_MODE=separate` and `GNF_PORTABLE_NO_IMPORT=1`, then call the
`window.electron` APIs and the real Settings controls listed below.

### Themes

- The bundled default (Midnight) renders: body background `rgb(11, 13, 42)`, no
  `#custom-css` node, no active custom theme.
- A user theme stored with `addCustomTheme` appears as a theme card in
  **Settings → Appearance**; clicking **Set theme** applies it live — `#custom-css`
  is injected, body becomes `rgb(9, 8, 7)` and `--gnf-accent` becomes
  `rgb(1, 2, 3)`.
- It survives an app restart: the relaunched window re-applies the stored active
  theme.
- Clicking **Unset theme** removes the injected CSS and restores Midnight.
- Applying a theme is renderer-owned: the theme card injects the CSS, while
  `toggleCustomTheme` only persists the flag and notifies the achievement
  overlay. Calling that IPC alone does not repaint the main window. That is
  existing behaviour, not a regression.

### Plugin lifecycle (current signed packages, no key migration)

- The official repository index is reachable and lists
  `gg.gamesnotfound.example-catalogue` 1.0.0.
- Installing it yields `trust: "verified"` with
  `publisherKeyId: "gg.gamesnotfound.extensions"` — signature verification
  still accepts the existing signed package unchanged.
- Disable → `enabled: false`; enable → `enabled: true`; re-installing the same
  signed version stays `verified`.
- Uninstall removes the package and leaves the bundled
  `gg.gamesnotfound.gog`, `org.hydra.itch` and
  `gg.gamesnotfound.recomplauncher` intact with the trusted key list unchanged.

### Provider functionality

- Bundled manifests expose providers and capabilities
  (`gg.gamesnotfound.gog.library` → `launch`; `org.hydra.itch.provider` →
  `launch`, `install`).
- `browsePluginProvider` never fabricates a catalogue: GOG refuses with
  "Enter an authorized GOG account session first", and providers that do not
  declare `browse` fail closed with `plugin/provider-catalogue-not-declared`.
- `getDownloadSources()` returns an array and the Settings download-sources
  surface renders.
- The download-source reason path (`download-source/source-unreachable`) was
  already covered by the 13-check harness and was not re-run.

### Hydra Services optionality

- `hydraServicesEnabled: false` persists across a restart.
- With services off the app still starts and Settings renders. The official
  catalogue is gated (0 results) — that is the optional paid surface by design —
  while local library, sources, plugins and save sync stay available.
- Turning services back on restores the official catalogue (30 results).

### Explicit save-sync ownership

- A brand-new library entry reports `enabled: false`, `managedByPlugin: false`,
  `legacyRetired: false` and `snapshots: 0`: GNF Sync claims nothing by default.
- The per-game control is reachable: game page → options → **Save Sync** sidebar
  section renders.

No product regression was found in this pass. The failures seen while building
the harness were test-expectation errors, all recorded above: `getMe()`
short-circuits while signed out instead of reaching the gated API, theme CSS is
injected by the renderer rather than by the toggle IPC, and bundled providers do
not declare a `browse` capability.
