# GNF provider and renderer checkpoint

- Launcher branch: `codex/gnf-provider-ui`. Latest tested source: `cdb0def9ceadc5827ab0498c691380aa3a19248e`.
- Freebuff base: `gnf/1.0.0-beta.2` at `1ef84a8264dc8d9ae992ea6364d135b71cc23858`. The `v1.0.0-beta.1` release and shared branches remain available for rollback.
- Extensions source: `kidseib/gnf-extensions`, branch `codex-gnf-provider-packages` at `59070edbd08e2ebe65d4d36c99c0352d42648979`.

## Implemented

- The app seeds both managed plugins for upgrades. The same IDs accept official signed updates. Disable and uninstall stop the plugin host and provider work, and a persisted uninstall marker prevents native fallback and reseeding. Installed games remain launchable through the library. The shared merge keeps stable game IDs and user metadata. The itch key and RecompLauncher data-folder choice follow the existing profile, with managed settings retained for reinstall.
- The app still owns the privileged Butler and RecompLauncher filesystem bridges, the native folder chooser, and the compatibility code for profiles where neither package has ever installed. The separate sandboxed packages own enumeration and registered actions. The itch package delegates install to the official app and advertises no uninstall action.
- GNF rail branding, shared palette, Home section styles and integration cards. The Extensions page has Browse and Installed views. Bulk TXT and multiline sources are inherited from Freebuff’s beta.2 branch.

## Verification

- `yarn validate:config` and `yarn check:seams` passed. 109 targeted tests passed on Node 24, covering signing, imports, publisher binding, plugin lifecycle, bulk sources and integration translations. This sandbox could not execute the checked-in 32-bit Linux 7-Zip binary, so the repository archive test used the `GNF_TEST_7ZIP_BINARY` override with an x64 helper. Targeted tests used `TS_NODE_TRANSPILE_ONLY=1`; Fork CI runs the full typechecks separately.
- [Browse](docs/screenshots/extensions-browse.png) and [Installed](docs/screenshots/extensions-installed.png) show the real Extensions renderer and styles with fixture IPC data. Chromium exercised keyboard switching and checked for horizontal overflow at 1024 px. The [Integrations fixture](docs/screenshots/integrations-disabled.png) exercised disabling and re-enabling both providers. Package signing and ZIP creation were exercised with an ephemeral key against a scratch trust store. The real packaging script rejected that key against the official public key.
- [Fork CI on the tested source](https://github.com/kidseib/hydra-more-integrations/actions/runs/47257578050) passed both typechecks and ran 3,095 tests with 3,073 passing, 22 skipped and zero failures. Its final format check flagged four files inherited from beta.2. Commit `32d9a7b` formats only those files, and the full local format check passed with the lockfile’s Prettier version. [CI rerun](https://github.com/kidseib/hydra-more-integrations/actions/runs/47258784216).
- The [Windows x64 portable build](https://github.com/kidseib/hydra-more-integrations/actions/runs/47257690484/artifacts/15804204861) at `cdb0def` passed all 13 packaged runtime smoke checks. The downloaded ZIP matched the artifact digest, and `gnf-launcher-1.0.0-beta.2-portable.exe` matched the included SHA-256 (`1f7c0a5536cdd0aa030bd2ced936dbe2abe7e335255c8086df5b92555f10552f`). Run it from a writable folder. It is a GitHub Actions artifact. The live release and publisher index were left in place.

## Resume

1. `corepack enable && yarn install --frozen-lockfile --ignore-scripts`, then `yarn typecheck && yarn test && yarn check:seams`. For actual packaging use a full `yarn install --frozen-lockfile`, then `yarn build` for the production bundle or `yarn build:win:portable` for the Windows portable build.
2. On a real profile, import RecompLauncher through the existing selected data folder and itch.io through its saved key and a fresh one-shot key. Exercise disable during import, uninstall, restart, reinstall and rollback. Check game IDs, artwork, favourites, collections, hidden state and playtime, and launch an already installed game with the plugin disabled. Smoke-test Hydra Cloud, torrents, achievements, Library and bulk sources. Live itch accounts, RecompLauncher installations and Hydra Cloud were unavailable on this host.
3. On the authorized signing machine, run `scripts/package-provider.sh` in the Extensions repo for each source directory. Publish archives and SHA-256 with the matching index entries only after compatibility checks. A RecompLauncher permission in the current live index can break older clients that validate all permissions when parsing. Stage it in an index for compatible clients or address older-client handling first. The official private key was unavailable here, so both package sources are staged and the live index is untouched.
4. Continue the UI refresh after live migration validation. This checkpoint covers shared chrome, Extensions and Integrations styling, with Library, Catalog, Downloads and Sources still using their existing page designs.

# Store SDK checkpoint

| Repository                 | Branch                  | Checkpoint                                               |
| -------------------------- | ----------------------- | -------------------------------------------------------- |
| Launcher                   | `codex/gnf-store-sdk`   | `59682ce016ae6b5b2ce46934e64344d133e011a4`               |
| Freebuff merge             | `gnf/1.0.0-beta.2`      | `81ecf52b5de982e381461251570fd851f3b8724d` via `fa1b157` |
| Extensions                 | `codex-gnf-store-sdk`   | `2681540`                                                |
| Previous portable rollback | `codex/gnf-provider-ui` | `cdb0def`                                                |

## User-reported defects

- `6ed1d07` uses the shared GNF identity in both custom title bars. Windows packaging selects the GNF ICO explicitly, ships it beside the app resources, and sets the packaged main window's taskbar identity. The portable workflow checks both PE executable icons and the resource hash.
- Windows redistributable checks use shared asynchronous probes with serial polling. `0a4e33b` removes synchronous path probes from Linux Proton discovery, including Flatpak tool discovery. The original freeze was reported on a user machine and still needs a before/after check there.
- Integrations uses the installed-plugin feed. Disabled entries show their status. Uninstalled entries disappear. The existing itch.io and RecompLauncher bridge panels remain available for their installed packages while their native controls move to shared SDK operations.

## SDK 3 and GOG

- SDK 3 adds declarative catalogue and credential fields for custom providers, trusted IPC for read-only browse and library import, owner-scoped cancellation, validated progress, and optional encrypted credential storage and deletion. New custom provider identities are scoped to the package and provider. SDK 1 and 2 retain their IDs and manifest compatibility. Imported owned titles can lack an executable. User-linked executables are preserved on subsequent custom imports.
- GOG lives in the Extensions repository with independent fixture tests and a signing recipe. It uses a current session supplied by an authorized client, filters the paginated Galaxy library to GOG releases, and retrieves metadata from GOG's Product API. The launcher controls its catalogue UI from the manifest. Launching manually linked executables uses the existing library path.
- Interactive GOG sign-in, refresh tokens, native downloads, installation, updates, and a Downloads job adapter are open. The staged package now declares launch, but has no install or job action. The real GOG endpoint accepted a public metadata lookup and rejected a synthetic token with HTTP 401. Real-account enumeration and downloads still need live verification.
- The GOG package is staged for the official Ed25519 signer. SDK 2 launchers can reject a mixed-version index. Publish GOG to a separate SDK 3 index, then add it for compatible launcher releases.

## Installation job checkpoint (unreleased)

- `6b9674955` and its follow-ups on `gnf/1.0.0-beta.3` add the SDK 3 persistent installation-job contract: install/update/uninstall jobs with stable IDs, real byte progress, host-computed speed/ETA, cancellation, opt-in pause/resume, destination selection, a validated installed-file manifest, restart recovery as `interrupted`, disable/update/rollback recovery, and a Downloads section with destination, progress and controls. Job actions no longer inherit the host's short action timeout. A provider that never answers cancellation is stopped after a 30-second grace period.
- Job support is opt-in per provider through `providers[].jobs` and requires SDK 3. SDK 2 providers, including the bundled itch provider, keep their existing external install path instead of being converted into a job. A custom game page now discovers a declared install provider and offers Install with a destination picker; a provider can only complete that job with a validated installed manifest. Interrupted jobs expose Retry in Downloads with the original destination. A declared provider launch is used for custom games with an executable, with native launch as the fallback.
- Local verification: `typecheck` (node+web) exit 0; 22 focused job/action/manifest/plugin-service tests pass; the bundled itch provider and plugin host runtime tests pass; Prettier clean on every touched file. **No GUI click-through or packaged runtime check** (no display server). The job service tests use temporary storage; no live provider returned a real installed manifest.
- Manual checks still required: start, pause, resume and cancel a job from a provider package; restart mid-install and confirm the same destination/bytes are shown as interrupted; disable the plugin mid-job; confirm the installed-file manifest and the launched executable on Windows and Linux. The GOG package still declares no `jobs`, install action, interactive sign-in, refresh flow or native downloader, so it cannot exercise this contract yet. Its `actions` remain catalogue-only.
- Still open from the roadmap: GOG interactive authentication/refresh, native GOG download/install/update, automatic installed detection, the GNF Sync extraction, Amazon Games via Nile, RecompLauncher catalogue expansion and the remaining visual refresh surfaces.

## Provider library checkpoint (unreleased)

- The RecompLauncher package keeps one SDK 3 package/provider identity at
  `gg.gamesnotfound.recomplauncher` / `...recomplauncher.library`. Its single
  `enumerate({mode})` serves installed imports in `library` mode and the live
  public `recomplauncher.com/pc-catalog-web.json` catalogue in `catalogue`
  mode. Installed markers come from the existing RecompLauncher integration
  library; catalogue entries never create library state. Artwork is limited to
  RecompLauncher's own HTTPS hosts. A declared launch action launches only a
  user-linked executable. Fixture tests cover both modes, installed detection,
  skipped invalid entries, malformed feeds and launch results.
- GOG now reads the Hydra library to mark owned catalogue entries as installed
  and exposes a declared `launch` action. It launches only an executable path the
  user linked; it still does not claim native download, install or update. Both
  GOG 0.2.0 and RecompLauncher 1.0.2 are now seeded under `resources/plugins`
  for new and bundled installs.
- The plugin host passes `library` or `catalogue` enumeration mode to the
  provider; SDK 3 can use the same identity for imports and browse results.
- A provider can return `legacyObjectId` for a record created before it adopted
  its scoped SDK 3 identity. Import updates that record in place and moves it
  to the scoped key, preserving favourites, collections, artwork and playtime.
- The plugin HTTP response limit is 4 MiB (from 2 MiB) so the complete
  RecompLauncher catalogue can be read within one bounded request. The request
  limit remains 1 MiB and URLs remain HTTPS-only.
- Local verification: 11 extension tests pass; `yarn typecheck` (node+web)
  exits 0; 41 focused manifest/provider-contract/plugin host/service tests pass. The real
  catalogue was downloaded (2.89 MB, 2,722 catalogue games parsed) to confirm the
  new bound, but no live provider account, GUI click-through or packaged runtime
  was available.

## Verification and preview

- Targeted launcher suite: 83 passed. GOG provider fixtures: 4 passed. Build configuration and custom seam checks passed. Chromium fixture IPC covered plugin disable and removal, catalogue pagination, import, progress, cancellation and credential clearing. [GOG catalogue fixture](docs/screenshots/gog-owned-catalogue-fixture.png)
- [Fork CI](https://github.com/kidseib/hydra-more-integrations/actions/runs/47264116253) and [Windows portable build](https://github.com/kidseib/hydra-more-integrations/actions/runs/47264073984) were dispatched for `59682ce`. For a repeat build, run `yarn install --frozen-lockfile`, `yarn typecheck`, and `yarn build:win:portable`.
- Manually verify the Windows taskbar and Explorer icons, Compatibility responsiveness, plugin removal after restart, theme Store/editor, a custom CSS theme, signed-in GOG, and the existing Hydra Cloud and torrent flows.

## Continuation

1. **Store jobs.** Add a provider task adapter to the existing download orchestrator. Define stable, persisted job identities and resolve short-lived URLs at execution or resume, with byte counts from the transfer. Scope installation to a user-approved destination, persist a manifest of installed files, and test disable, cancellation, update and rollback. Adapt gogdl as an explicitly versioned system dependency, review its distribution terms, and keep ownership validation in the GOG plugin.
2. **Amazon Games via Nile.** Validate Nile login and owned-game enumeration with a real account. Map the output through the same owned catalogue, job and launch contracts. Stage it as an independent package after the GOG job contract is proven. Apply the same acceptance tests to additional stores before listing them.
3. **RecompLauncher.** Identify a supported catalogue source separately from installed-game discovery. Replace legacy settings cards after the SDK can represent credential help, folder selection and provider status. Use the job adapter for user-approved installation and updates.
4. **Unified views.** Share provider game identities across library, catalogues and Downloads. Make action availability depend on actual provider capabilities and enabled state. Preserve native Steam, Epic and Classics behavior and existing Hydra Cloud and theme compatibility.
5. **GNF Sync.** Start with existing Ludusavi manifests and local backups. Use the established save-sync code with Rclone or Syncthing as opt-in transport. Preserve official Hydra Cloud, surface conflicts, and verify recovery across two profiles before making automatic restore available.
6. **GNF visuals.** Extend approved colors and layout to Library, Catalogue, Downloads and Sources. Only offer real installed or published integrations in the marketplace.
7. **Signing and releases.** Sign publisher packages on the authorized signing machine with `scripts/package-provider.sh` in the Extensions repository. Test the on-disk update and rollback paths, publish manifest-matched SHA-256 values and use a compatible index.
8. **Repository rename.** The connected GitHub integration's rename request returned HTTP 403 even though it reported repository administration permission. A signed-in owner can use GitHub **Settings → General → Repository name** to rename it to `gnf-launcher`. Verify the fork parent, branches, tags, release assets and old updater routes through GitHub's redirect. Then update origin, package/release metadata, seam checks, links and feed configuration. Keep the old repository name reserved so existing clients can follow the redirect.
