# Beta.7 packaged test packages (2026-12-04)

Source: launcher `development` at
`5bac5c8eb00310f845c025691b52d3d7c8e29e75`; extensions `main` at
`006a58c4a2459be78dbb426312b804a3cc82ee25`.

These are staging CI artifacts from the latest development source. They are
**not a Beta.7 release** and the product version string is still
`1.0.0-beta.6`; the Beta.7 version bump and publication remain blocked on the
signing decision. The code includes the Beta.7 plugin host, GNF Sync provider
bridge and Hydra Services control plane.

## Packages

Build run: <https://github.com/kidseib/gnf-launcher/actions/runs/47472832663>

| Platform             | Artifact                      | Direct artifact link                                                                | SHA-256                                                            |
| -------------------- | ----------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Linux AppImage       | `Build-staging-ubuntu-latest` | <https://github.com/kidseib/gnf-launcher/suites/128372591554/artifacts/15912678953> | `eb90eef6389f801ced1f1576f982fc149cbe8a3b57cef10104c9fbd0a5a04fe9` |
| Linux DEB            | `Build-staging-ubuntu-latest` | same artifact                                                                       | `28a2228ea332b82cf995b274628db63b584773a3033a6a53a35fd9d2f09c2a7a` |
| Linux RPM            | `Build-staging-ubuntu-latest` | same artifact                                                                       | `0b5cbea08d42ba5b4e2c67d47ae568f302c8d5e744b4312a07c8467ae742519a` |
| Windows portable EXE | `Build-staging-windows-2022`  | <https://github.com/kidseib/gnf-launcher/suites/128372591554/artifacts/15912489171> | `6d8e875a87a832ffb9e5564ce3be0489101d7b56adad412bca09d356237faaf7` |

Artifacts expire after three days. The links require a signed-in GitHub account
with access to the repository. The production build of the same commit is in
the same run (`Build-production-*`, artifact ids `15913220607` and
`15913032304`); use the staging artifacts for testing.

## Packaged Linux smoke test

Command:

```bash
xvfb-run -a node scripts/smoke-packaged-runtime.mjs \
  --app /path/to/squashfs-root/gnf-launcher
```

Result: **13/13 checks passed** against the extracted AppImage:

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
| Launcher `test:sync`                    | 46/46                                                                 |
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
