# Beta.7 package validation (2026-12-05)

Source: `beta7-publisher-keyring` at
`8eef03aea7848901efb08128b9678d102297fa9e`; extensions `main` at
`0e43fd0e8a6f1bd1a748e7cef64706f29ff3b4be`.

These are staging CI artifacts from the publisher key-ring branch. They are
**not a Beta.7 GitHub release** and nothing was published to stable `main` or an
existing release. The packages are versioned `1.0.0-beta.7`.

## Packages

Build runs:
[Linux](https://github.com/kidseib/gnf-launcher/actions/runs/47491605344),
[Windows](https://github.com/kidseib/gnf-launcher/actions/runs/47491607130).

| Platform             | Artifact                     | Direct artifact link                                                                | SHA-256                                                            |
| -------------------- | ---------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Linux AppImage       | `gnf-launcher-linux-x64`     | <https://github.com/kidseib/gnf-launcher/suites/128422109183/artifacts/15922780526> | `9925a209fa5677ebe41b49728c9378cc515482d9a1508c10f45a45cb0c676705` |
| Linux DEB            | same artifact                | same                                                                                | `c9c545aabcfa96d4f7853ff194ca37a86628f12353c453f8ec064cf3d9698f86` |
| Linux RPM            | same artifact                | same                                                                                | `050311501f4f7870e494100e692df37dde343b8ec51296ab2fdb5ce493ed2b52` |
| Windows portable EXE | `hydra-windows-x64-portable` | <https://github.com/kidseib/gnf-launcher/suites/128422114722/artifacts/15921467112> | `559c64661b1c816d28c61a8b146aa53f07f16295f1da124cb6529aac4426fda3` |

The builder's own `SHA256SUMS` files match these values. The Linux run executed
the AppImage, deb and rpm runtime smoke tests; the Windows run executed the
portable behaviour smoke test. The release/publish jobs were skipped in both
runs.

Artifacts expire after three days. The links require a signed-in GitHub account
with access to the repository. These staging artifacts are the ones to test.

## Packaged Linux smoke test

Command:

```bash
xvfb-run -a node scripts/smoke-packaged-runtime.mjs \
  --app /path/to/squashfs-root/gnf-launcher
```

Result: **13/13 checks passed** against the final `8eef03aea` AppImage with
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

Windows was not executed in this environment. The portable EXE is built and
checksummed, but it still needs a real Windows smoke run.
