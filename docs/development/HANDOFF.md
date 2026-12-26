# Agent handoff — GNF Launcher

Read `START_HERE.md` at the repository root first, then this file. The dated
sections below preserve the Beta.7 transition and each later release for
history.

**Current release: `1.0.16`** (Windows x64 and Linux x64), 2026-12-26.
Beta.7 was never published. **1.0.8 never shipped**; its empty draft release and
stray tag were deleted on 2026-12-09.

**Still open:** the Windows builds are unsigned, and nobody has clicked through
an installed build by hand. The packaged runtime checks in CI are not a manual
GUI test.

## 1.0.16 upstream fixes session — 2026-12-26

Base `15154d594` (1.0.15). Upstream Hydra is the native Rust 5.x app, so these
are adapted ports in the Electron/TypeScript code, not cherry-picks.

**Came in:** managed Epic games keep their own Wine prefix when the default
prefix folder changes (5ea75f8b2); the play time of an emulator game still
running when the launcher quits is saved as local and unsynced play time
(10d9b077e); downloads require the remaining size plus the 512 MB margin and
the download engine's 1 GB minimum free space in the dialog, queue and Epic
installs (535113eb0 free-space part).

**Skipped:** Proton log opt-in setting (1b735668d; new compatibility settings
and UI in the main window and Big Picture, GNF keeps Proton logs on); the
one-time prompt to recover an already-wrong Epic Wine prefix pin (a4e202807;
new UI flow, so an affected game must pick its prefix in Game options →
Compatibility); Big Picture features and fixes for the Rust app (collections,
torrent file selection, notifications, Guide button, quit menu, file picker,
Linux compatibility settings and others); profile widgets and web profile
(Hades, Resident Evil 7, Nine Sols, Hollow Knight, Dave the Diver and others);
recomp mods/settings/API; save-stats; Instant Gaming prices and download
option; download-sources local index/matcher (8d196b1cf) and account import;
i18n daylight-saving fixes (c47d4d252, 95657aa5f) exist only in Hydra's Rust
date code while GNF uses date-fns in JavaScript; archive password cleanup
(f142a3c9a) is a refactor with no behavior change; upstream CI and release
changes.

## 1.0.15 upstream fixes session — 2026-12-23

Base `47de6dcbe` (1.0.14). Upstream Hydra is now the native Rust 5.x app, so
these are adapted ports in the Electron/TypeScript code, not cherry-picks.

**Came in:** Steam sharded appinfo and linking/correcting installed games to
Steam executables (90ad5c991, 5ea269cd5, b4b02c5f7) with hand-picked paths kept
(7e68ca806); Steam playtime plausibility and fallback (7def07be9, e3b9f7f49);
Steam cloud-save account from the Windows registry (85cf2fbb5); Windows
elevation without `-EncodedCommand`/`-ExecutionPolicy Bypass` (f4ae24faa);
game-page tabs, centering and description handling (794e9bca5, 7b30df1e4);
download ETA meter and pause reset (80d2ac213, 183218d60 estimate part,
3aedab526); download-source startup refresh, serialized writes and removed
sources staying removed (3b598608c, ed0b367b5, e74a3bc8a); Windows shortcuts
opening the deep link alone (f4cb7157f, cf153dda5, f13066e48).

**Skipped:** overlay, AMD legacy-GPU rendering, WebView2 runtime wait, clipboard
DIB handling and torrent failed-save retry (native-only); profile widgets/web
profile, recomp/PS4, save-stats, download-sources local index, Developer
section, upstream CI changes (out of scope or needs new services). Native-only
parts of the game-page fixes (842b49774, 423927313, fbc58c8c4) do not exist in
the Electron renderer; 7b30df1e4 centering was adapted to media.

## 1.0.9 release-reliability session — 2026-12-09

Session start **02:31 UTC**, base `e11ef055` (1.0.7 merged and published),
release commit `834f7ee34255f2c1ae2d34df2d2603d7c5d27395`, tag `v1.0.9`. This session did only two things: make
the release gate independent of the internet, and make each platform compile
once before testing and publishing.

The first cut, `v1.0.8` at `9883b61`, **never shipped**: its build passed but
the saved-artifact test job stopped because `npm install ws` refused the repo's
`please-use-yarn` engine rule. It had no assets. The empty draft release and
its stray tag were deleted on 2026-12-09.

### 1.0.7 state at session start

`v1.0.7` is published (prerelease, 2026-12-09T01:21Z) with the setup, portable,
blockmap, AppImage, deb, rpm, both updater YAMLs and both checksum files. The
Windows and Linux release workflows succeeded at `e11ef055`. The AUR update job
failed (`48204091455`); AUR is outside this session.

The reported Windows failure was the **runtime smoke check**: it waits for live
catalogue cards and live artwork, and the public artwork API timed out after
20 seconds. The build was good; the check depended on an outside service.

### What changed

- `scripts/smoke-packaged-runtime.mjs` now takes `--suite=core|live|all`.
  `core` checks only local behaviour: shell renders, local library loads,
  Settings and Big Picture render, download-source validation returns a real
  error, and the renderer throws nothing. `live` keeps the catalogue, artwork,
  game-detail and game-asset checks. Default is `all` for manual runs.
- Both release workflows now have three jobs: `build` (compile, test, checksum,
  upload artifact), `test` (download that artifact, verify its checksums, run
  the packaged `core` checks on the delivered formats), and `release` (download
  the same artifact, verify again, publish). A failed test or upload never
  recompiles.
- The live check runs as a separate `continue-on-error` step. An API outage or
  a slow artwork response cannot fail the release.
- Publishing uploads only asset names that are absent. `--clobber` is gone, so
  a published file is never replaced. A retry after a partial upload fills the
  missing names and keeps the rest.
- Windows publishes exactly the setup and portable it tested. Linux publishes
  exactly the AppImage, deb and rpm it tested. Each release job re-downloads the
  published files and verifies `SHA256SUMS-*.txt`.
- Version is `1.0.9`; notes are in `release-notes/1.0.9.md`.

### Evidence

Fill this table from the runs, not from expectation.

| Check                                             | Result                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| Typecheck and unit suite (Windows)                | PASS, run `48218324373`                                            |
| Windows `core` (portable and installed)           | PASS                                                               |
| Windows `live` advisory (real API)                | Step reported success; `continue-on-error` means this is not proof |
| Typecheck and unit suite (Linux)                  | PASS, run `48218324196`                                            |
| Linux `core` (AppImage, deb, rpm)                 | PASS                                                               |
| Published Windows assets re-downloaded and hashed | PASS, see hashes below                                             |
| Published Linux assets re-downloaded and hashed   | PASS, `sha256sum -c` all OK                                        |

The setup SHA-512 matches `latest.yml`, and GitHub's stored asset digests match
the downloaded SHA-256 values. **Defect carried by this release:** the Windows
`SHA256SUMS-windows.txt` lists only `latest.yml` (78 bytes) because the
packaging filter escaped the dot twice. The workflow is fixed on `development`
(`a0d7b27`). No asset was replaced; the verified hashes are in the release
body.

### Measured release cost

1.0.7 baseline, start to publish: Windows **34 min**, Linux **43 min**.
1.0.9 with the new pipeline: Windows **24 min** (10 min faster), Linux **44 min**
(1 min slower; its runner spent longer installing dependencies). The lasting
gain is retry cost: a failed packaged test re-runs only the test job, not the
20–25 minute build. The 1.0.8 cut proved this — its build stayed valid while the
test job failed.

### Updater rollback — the one-step way back

The Windows updater reads **`latest.yml`** from the release it selects. A tester
build is a plain numeric version marked as a GitHub **prerelease**; installed
builds only opt into that feed when their own release is marked prerelease, so
a stable install never receives a tester build.

If a tester build breaks:

1. **Set that GitHub release to draft.** The tester scan ignores drafts, so no
   other tester is offered it. This is the one step.
2. Tell affected testers to install the previous `gnf-launcher-<version>-setup.exe`
   from the earlier release. Profiles and portable data are preserved; do not
   delete `latest.yml`, the tag or any asset.
3. Never delete or move a published tag, and never overwrite an asset. Publish
   a higher version built from the last good commit instead.

### Next session — plan only, not started

**Known policy gap to close first.** `release-metadata.mjs` decides
`prerelease` from a `-` in the version, so a numeric `1.0.9` makes the workflow
create a normal release. `v1.0.9` is a prerelease only because it was created
before the workflows ran. Before the next cut, make the channel an explicit
input (`tester` or `stable`) and refuse to publish a tester build without it.

**Priority 3 — automated releases.** Add one maintainer-triggered workflow
(`workflow_dispatch`) that validates the version and tag, runs tests, builds
both platforms once, stages a draft release, uploads assets, re-downloads and
verifies every checksum, and only then publishes as a tester prerelease. Keep
the existing tag-triggered workflows as the fallback until the new path has two
clean runs. Add a release-time metric (tag to published) and a guard that
refuses a tag whose version is not unused.

**Priority 4 — auto-updates.** Verify a 1.0.7 installation updates to 1.0.11
and a 1.0.11 installation refuses a downgrade. Test an interrupted download, a
checksum mismatch, and a failed install, then confirm the app still starts and
retries. Portable self-update stays a download-and-verify banner: it must never
replace the running EXE. Keep stable and tester feeds separate and prove a
stable install is never offered a tester build. Record the exact recovery steps
for each failure.

## 1.0.7 repair candidate — 2026-12-08

Work is isolated on `codex/gnf-1.0.7-unified-install` from development
`b871dfd26`. The package version is 1.0.7; **not a published release**.
Do not tag or promote until full CI and Windows acceptance pass.

- RecompLauncher: joins legacy and SDK-scoped imported IDs to the catalogue,
  fills missing art/description/developer/tag fields without overwriting user
  settings, and handles artwork in the plugin sandbox. The privileged host
  fills metadata for existing signed packages; no signing/index bypass.
- Global search and modern Catalogue now include existing local provider
  entries, preserving their operational IDs. Catalogue matches are separate
  from API-filtered results; this does not claim all remote provider catalogues
  are available globally before import.
- GOG: bearer-based identity and owned Galaxy release API response support,
  bounded product metadata lookup and actionable profile failures. Real-account
  sign-in, token refresh, and installation still need Windows testing.
- Download options now separate store/integration routes from configured
  source filtering, include provider-managed installs where supported, and
  keep Steam ownership and Epic connection checks. Unverified ownership only
  offers a Steam store link, never a native install claim.
- Settings → Download sources includes recorded feed host links and the Hydra
  source directory link. A feed host is not a verified publisher homepage.
- Installed Windows builds retain approved updater behavior. A tester whose
  own published numeric release is marked prerelease can detect a newer numeric
  test release and use its exact release-specific updater manifest, subject to
  the existing version and download-approval gate. Stable installations retain
  the normal feed. Portable Windows builds automatically detect numeric
  releases with a portable and checksum asset. The banner opens the official
  release page, does not replace the running portable binary, and does not
  verify a download itself.

Local evidence: 110 initial targeted tests passed using Node 24's TS
transform and relative import resolver, then project dependency installation
completed. Node/web typecheck and repo-wide Prettier check passed. Renderer
and plugin-service tests passed 60/60 with a compatible x64 test-only 7-Zip
binary (the sandbox cannot execute the bundled i386 binary). Additional updater
policy tests passed 15/15 after extending the installed tester feed.
22 seams, release channel and service configuration passed. The local bundle
build was killed by the resource limit during concurrent full-suite testing;
full suite and packaged Windows runtime are pending GitHub CI. No release
assets were modified.

Acceptance: reimport Recomp and search for a known installed title; GOG email
code → connected account → owned list; Steam/Epic/itch/provider options on
a known owned game with and without source filters; source links; portable
update banner from an older build (installed update separately). Preserve all
original Hydra and extension functionality.

## Current release status — 2026-12-08

- **GNF Launcher 1.0.6** is the current Windows test prerelease:
  [release `v1.0.6`](https://github.com/kidseib/gnf-launcher/releases/tag/v1.0.6),
  tag `v1.0.6` -> `1715e210626da0237145b3cca4957ce38edf329f`, prerelease and
  published from `development`, not the latest release.
- Windows Release
  [`48063480484`](https://github.com/kidseib/gnf-launcher/actions/runs/48063480484)
  and Fork CI
  [`48063476034`](https://github.com/kidseib/gnf-launcher/actions/runs/48063476034)
  are green on the tag's commit; the workflow's unpacked, portable and
  silently-installed smoke tests all passed.
- Published assets, downloaded again without authentication and matched:
  `GNF-Launcher-1.0.6-Windows-Portable.exe` **241,065,158 bytes**, sha256
  `09ee32ae696b71b5c012515e2868f1b5d955c404ca559c28a1a2abc01a69364b`; setup
  `gnf-launcher-1.0.6-setup.exe` **268,920,821 bytes**, sha256
  `119f762c92a6239d3e1a131e18148e8c0b928387d727453bfc0ee06c7fe4e9a6`.
  `SHA256SUMS-windows.txt` on the release verifies all four entries, and
  `latest.yml` carries the setup's sha512 and size.
- Release notes: [`release-notes/1.0.6.md`](../release-notes/1.0.6.md). The tag
  points at `1715e2106`, whose copy of that file still has two known-limit lines
  corrected in `bea11767e`; the release body was refreshed from `development`
  and the tag was deliberately not moved.
- Release details for the previous line: see **GNF Launcher 1.0.5 — GOG sign-in
  fix, 2026-12-07** below.
- Live GOG with a real account, live Steam sync and the physical two-PC save
  check still require a human on Windows.

## Save Sync first-class increment — 2026-12-07

This development increment did not change the version, tag or any release.
**GNF Launcher 1.0.5 was the current test prerelease at the time.**

- Save Sync now lives at **Settings → Save sync**, directly beside
  **Extensions**, with the master switch, save location and its probe test,
  per-game switches and the two-PC conflict rule. A game's **Options → Save
  sync** tab is the same state, not a second implementation.
- The built-in engine works without the optional signed GNF Sync extension;
  the extension uses the same bindings and folder. New IPC handlers are
  `getSaveSyncDashboard`, `setSaveSyncMasterEnabled`,
  `setSaveSyncGameEnabled`, `retrySaveSyncGame`, `resumeSaveSyncBuiltIn`,
  `selectSaveSyncFolder`, `selectSaveSyncSuggestedFolder`,
  `testSaveSyncFolder` and `openSaveSyncFolder`.
- Both surfaces now render one shared `SaveSyncState` derivation and one
  `describeSaveSyncState` descriptor. A master switch that is off is always
  **Off** and its text says Hydra Cloud automatic sync can resume, matching
  `shouldKeepHydraAutomaticSyncPaused`, which checks the master switch before
  the retirement guard. An installed but disabled extension is **optional/off**
  while built-in Save Sync is **On**; a retired disabled extension is
  **Paused**, and a removed extension is said to be removed rather than
  installed. Toggling the master switch or a game no longer enables or disables
  the optional extension behind the user's back.
- Folder and per-game writes plus explicit resume go through the shared
  `save-sync/ownership` service. The plugin -> built-in -> plugin test changes
  the folder and game choices in each mode, re-enables the extension, and
  proves the latest values survive with no stale migration values. The Hydra
  pause gate is injectable and has its own tests, not only a policy-helper test.
- The Home hub's old Save Sync pill was removed. It read only
  `saveSyncFolderPath`, called a folder "Sync folder set" even when Save Sync
  was off, and navigated to Extensions instead of Settings. Settings and the
  game panel are now the only Save Sync surfaces.
- Snapshot publishing stages inside the destination, flushes files and
  metadata, then renames; collisions are refused and earlier snapshots are
  kept. Failed remote snapshots are recorded per game and retried from Settings
  or the game panel. Remote snapshots cannot be deleted from this PC.
- `GNF_SAVE_SYNC=0` is the build-time shipping switch: it omits the Settings
  entry, game Options category, IPC handlers and automatic pre/post hooks.
  The default is present. Details are in [`../SAVE_SYNC.md`](../SAVE_SYNC.md).
- Documentation was reconciled: `SAVE_SYNC.md` now points at Settings, and the
  dated decision entry in `DIRECTION.md` supersedes the old “optional future
  plugin” vision while preserving official Hydra Cloud and folder-backed
  credentials policy. The note for the next release was
  `release-notes/1.0.6.md`; it has since shipped as 1.0.6.
- Local verification: `yarn test:sync` passed **70/70**, including the new
  master-off text/decision agreement, the four ownership states, the shared
  removed-vs-disabled descriptor, the actual Hydra pause gate, and the full
  plugin -> built-in -> plugin reconciliation cycle. Both typechecks, ESLint on
  the changed files and Prettier passed; and a production build with
  `GNF_SAVE_SYNC=0` completed with no Save Sync page text in the renderer
  output.
- Fork CI passed on `697a04d97a44a1209f6ab764f6d34f2656761402`:
  [run `47956640828`](https://github.com/kidseib/gnf-launcher/actions/runs/47956640828)
  reported **3,374 tests / 3,352 pass / 0 fail / 22 skipped**. The GNF Sync
  real-file end-to-end and GOG sign-in window end-to-end jobs also passed. An
  earlier run on the feature parent (`20d8cdf38`) failed only because the
  process-watcher test seam had not stubbed the new build-time constant; that
  seam is fixed in `697a04d97` and the file passes 23/23 locally. This handoff
  edit is docs-only.
- A full `yarn test` on this Windows host hit Windows child-process
  initialization failures (exit code `3221225794`) after the save-sync suites
  had passed. Fork CI is the all-suite gate for the pushed commit.
- Live Windows GUI, a provider folder disappearing mid-write and two physical
  PCs were not run in this workspace and remain human checks.
- Known build-switch limitation: with `GNF_SAVE_SYNC=0`, the preload object
  still exposes inert Save Sync method names. Every IPC handler and hook is
  absent, so those methods reject; no UI or automatic action can reach them.
  This is documented rather than silently claiming the bridge has no names.

## Repositories

| Repository | URL                                       | Default branch | Role                         |
| ---------- | ----------------------------------------- | -------------- | ---------------------------- |
| Launcher   | https://github.com/kidseib/gnf-launcher   | `development`  | Product source               |
| Extensions | https://github.com/kidseib/gnf-extensions | `main`         | Signed plugin index/packages |
| Upstream   | https://github.com/hydralauncher/hydra    | `main`         | Read-only Hydra upstream     |

The launcher repository was renamed from `hydra-more-integrations`. GitHub
redirects the old repository and release URLs. The old name is intentionally
not recreated.

## Refs at 2026-12-05 (historical)

This table records the Beta.7 transition state. The current release and tag are
in **Current release status** above.

| Ref                                              | Commit                                       | Meaning                                             |
| ------------------------------------------------ | -------------------------------------------- | --------------------------------------------------- |
| `main`                                           | `b9b1a1937`                                  | Validated beta.6 source promoted without force      |
| `development`                                    | `095409251` app source; CI proof `2d8d8c2b0` | Beta.7 candidate source with local ASAR fix         |
| `maintenance-2026-12-04` tag                     | points at this commit's HEAD                 | Non-release recovery checkpoint for the maintenance |
| `v1.0.0-beta.6` tag                              | `011abed7a`                                  | Prerelease current on 2026-12-05                    |
| `v1.0.0-beta.3` tag                              | `23fef0ad2`                                  | Earlier published prerelease                        |
| `v1.0.0-beta.2` tag                              | `427ae292e`                                  | Earlier published prerelease                        |
| `v1.0.0-beta.1` tag                              | `333dc8af6`                                  | First GNF prerelease                                |
| Extensions `main`                                | `483b796`                                    | Two staged updates; GOG archive; public key         |
| `archive/beta7-publisher-keyring` tag            | `4865f4303`                                  | Archived pre-merge key-ring branch                  |
| `archive/gnf-sync-beta7` tag                     | `fa9559db0`                                  | Reconciled Beta.7 working branch archive            |
| `archive/beta7-gnf-sync-plugin` tag              | `e429897e3`                                  | Retired short-lived plugin session branch           |
| Extensions `archive/beta7-gnf-sync-provider` tag | `00cf28490`                                  | Retired extension source branch archive             |

`main` was fast-forwarded from the old `origin/main` (`e815168cd`) to the
validated beta.6/zip head `b9b1a1937`. No force-push was used. On 2026-12-05,
`beta7-publisher-keyring` was merged into `development` with merge commit
`6b7b59532`, archived as `archive/beta7-publisher-keyring` (`4865f4303`), and
removed as a work branch. `development` and `main` are the only launcher
branches; Beta.7 has no tag or release.

## Beta.7 publisher key ring (2026-12-05)

The approved backward-compatible rotation is implemented on `development` at
merge commit `6b7b59532`, based on `development` at `202f5c914`.

- `df63738fa` added the publisher-ring policy module and forward-only migration
  rules.
- `6c9b9d3b8` wired the ring into plugin install, trust seeding, repository
  key binding and rollback rebinding.
- `1c54bd172` and `0d371ceba` added ring, binding and old-signature tests.
- `084ec6139` made the artifact-only signing workflow key-id aware and
  fail-closed, documented owner key custody, and bumped the product version to
  `1.0.0-beta.7`.
- `efbe2d5a3` fixed the catalogue render loop that caused intermittent packaged
  smoke timeouts while LevelDB opened.
- `bda5a7538` proves an explicitly removed publisher key disables its package
  and stays removed after restart.
- `596add0d0` revokes unbound verified packages by their actual signature key.
- `0c38fb5a8` covers revocation when no registry key binding exists.
- `2d81d5ccf` and `f02e58d2e` keep the signing workflow signed-only and pass
  dispatch inputs through environment variables.
- `8eef03aea` rejects two ring key ids that share one public key.
- The signing workflow was dispatched without a secret in run
  [`47491628000`](https://github.com/kidseib/gnf-launcher/actions/runs/47491628000):
  provider tests passed, the key/secret gate failed, signing was skipped and no
  artifact was uploaded.

Extensions `main` at `483b796` registers both publisher keys. The workflow now
signs only with the key marked `active`, runs from `development` behind the
`publisher-signing` environment, packages with the launcher-owned script, and
verifies the artifact before upload. It still never publishes an index or a
release.

The rotation is now configured. On 2026-12-05 the owner authorized generation
of `gg.gamesnotfound.extensions.2026` (SPKI SHA-256
`c956bd04702b70dbcc5b46f028b26ab2c22563c5e1d969085b6c4f7c251c202c`). The
private key stayed outside both repositories with an owner-only ACL and an
AES-256 encrypted removable backup whose passphrase is DPAPI-protected and
never printed; it was never committed, uploaded as an artifact or logged. The
public key is on extensions `main` at `9a436fc`; the launcher ring at
`6158ea0a8` (hardening `019264e1c`) has the new key `active` and
the original `legacy` with a published-version cutoff; and
`GNF_PLUGIN_PRIVATE_KEY` is configured and verified through the Actions secrets
API.

The official workflow then signed sync-provider 1.0.0, recomplauncher-provider
1.0.3 and gog-provider 0.2.0 (runs `47577227728`, `47577231283`,
`47577235126`), then re-signed sync-provider under the hardened workflow (run
`47580647641`). Each artifact verified against the public key and its staged
source. No index or release was published. Exact evidence is in
[`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md).

## Beta.7 start (2026-12-04)

Beta.7 is active on `development`; Beta.6 remains the current published
prerelease and `main` remains the promotion line. The first two pushed
increments are:

- `7527d30a5` — manifest-driven provider cards. The native itch.io and
  RecompLauncher settings files are deleted; every installed provider renders
  through the shared provider card. The signed itch 1.0.1 package keeps working
  through the declared `integration:itch` capability and the existing encrypted
  key, and the RecompLauncher 1.0.2 source reads `libraryPath` from its manifest
  setting. The integration-card header reflows without overlap and the Settings
  rail becomes a horizontal scroller at 900 px and below. Renderer QA at
  800/1024/1440/2560 px is in `docs/screenshots/beta7-integrations-*.png`.
- `c8bd72bb1` and `f8c6d8a0d` — Save Sync pre-launch pull and its hardening. A per-game opt-in restores a newer
  snapshot from another PC after the existing safety snapshot, runs before
  standard, classic and Recompilation launches, and is exposed in the Save Sync
  tab. The pull is skipped when local save files changed since the last snapshot,
  so the newer snapshot stays available for a reviewed restore. Enabling GNF
  Sync suppresses Hydra Cloud automatic sync through both the legacy and v2
  paths, including the open upload and Recompilation, while its folder is
  configured and available; if the folder disappears, Hydra resumes as the safe
  fallback. It creates a Recompilation post-exit snapshot, and safety snapshots
  are tagged so another PC never auto-pulls them. Manual Hydra Cloud actions
  remain. Steam/Epic client-side sync still needs the user's own attention and is
  called out in the UI.
- `877b01433` and `235903e9c` — final Beta.7 hardening. A selected save-sync
  folder is ready only when it is a directory, the `Hydra Save Sync` child is
  absent or a directory, and the folder is writable; a cloud client that leaves
  a read-only mount or a file in the child's name now falls back to Hydra Cloud
  instead of failing every GNF backup. A restore records its own completion as
  the local save state, so restored mtimes are not mistaken for unsnapshotted
  progress on the next pull-enabled launch. At 800 px the active Settings rail
  button scrolls itself into view, and the 800 px QA screenshot was refreshed.
  Focused Save Sync tests 13/13 pass; full suite 3099 tests / 3086 pass / 0
  fail / 13 skipped (the earlier 3145 count was produced by a wider fixture
  run and is superseded).

GNF Sync now exists as an independently installable SDK 4 save provider source
in `kidseib/gnf-extensions` on `main` (`00cf28490`, `gg.gamesnotfound.sync`
1.0.0). The source is staged only: no index entry, signed package or release was
published. The launcher owns the folder-backed transfer engine and exposes it
through the capability-scoped `hydra.saves` bridge. The plugin is **unsigned**
and no packaged GUI or real two-PC recovery run exists. Do not publish Beta.7.

The Beta.7 work branch was reconciled with the three newer development commits
in merge `32cef2de3`; all 38 working commits and all three development commits
remain reachable. CI on `development` `fa9559db0` passed: Fork CI
[`47463434601`](https://github.com/kidseib/gnf-launcher/actions/runs/47463434601)
ran the full suite **3167 tests / 3145 pass / 0 fail / 22 skipped** and the
real-file GNF Sync suite **35/35**; Build
[`47463434492`](https://github.com/kidseib/gnf-launcher/actions/runs/47463434492)
passed Windows and Linux. Packaged validation runs
[`47463286037`](https://github.com/kidseib/gnf-launcher/actions/runs/47463286037)
(Windows) and
[`47463288457`](https://github.com/kidseib/gnf-launcher/actions/runs/47463288457)
(Linux) were dispatched from `44745ab05`; their artifacts are the packaged test
output and are not published as a release.

The artifact-only signing workflow
`.github/workflows/package-provider.yml` is on `development`. It reads
`GNF_PLUGIN_PRIVATE_KEY` from the `publisher-signing` environment secret only,
verifies it against the trusted public key, and never publishes an index. The
secret is configured and the 2026-key runs succeeded; the earlier unsigned run
`47463440376` is retained only as history. Never commit or paste a private key into chat.

Launcher work is on `gnf-sync-beta7` (`66361d6b`): per-game opt-in is
authoritative, migrated legacy toggles reach the provider, a disabled or removed
provider keeps Hydra Cloud paused for games it owned, safety snapshots are never
pruned, and the provider lifecycle is covered by a signed-package test. The
saves bridge now wraps game arguments and forwards the post-exit running-state
option, unsnapshotted local saves count as a conflict, a failed scan fails
closed, and a restore resets the local sync baseline. The
full suite passes 3145/3167 with 22 skipped; extensions tests pass 21/21.
Signing uses the configured 2026 key through the official workflow; no private
key is present in this workspace.

Upstream was fetched during this start. The eight outstanding `upstream/main`
commits (`27a4239a8` Steam Store sync through `1582ab849` torrent resume) were
reviewed separately; they touch Steam Store/library sync and download resume,
not the GNF integration or Save Sync files. They are not merged in these
increments, so upstream mergeability is preserved for a dedicated sync.

M5 provider publication remains blocked on reviewed index entries: the workflow
has signed RecompLauncher 1.0.3 and GOG 0.2.0, but neither is indexed yet. No
verification was bypassed. The Windows/Linux Beta.7 assets are not built or
published from this development state.

## Beta.7 hands-on continuation (2026-12-05)

Three packaged-runtime sync defects were found and fixed while running two
isolated profiles against one shared folder:

- `6315898` (extensions) ignores only `save-sync/no-saves` when creating the
  pre-pull safety snapshot, so a machine that has never run the game can pull.
- `9991c23ee` stops passing `--wine-prefix` to `ludusavi restore`; bundled
  Ludusavi 0.29 rejects it.
- `db3cf3e22` records each snapshot's custom save root and copies the recorded
  subtree into the local custom path on restore. Without this, PC B restored
  into PC A's folder because Ludusavi's mapping stores absolute paths.

Validated on the AppImage built from `db3cf3e22`: PC A backup, PC B
fresh-machine pull, PC A pull of PC B's snapshot with safety snapshots,
cross-machine manual restore, and a local-progress conflict that refused the
pull. `typecheck:node` passed, `test:sync` passed 46/46 and plugin tests 11/11.
Raw evidence is summarized in `BETA7_SYNC_SESSION.md` checkpoint 10 and
`BETA7_TESTING.md`.

The publisher key rotation is complete through signing. `GNF_PLUGIN_PRIVATE_KEY`
is configured as a `publisher-signing` environment secret, and the official
runs produced new-key packages, including the final hardened GNF Sync run. The
earlier test-signed GNF Sync package is superseded by the official 1.0.0
artifact; it is not published or indexed yet.

## Beta.7 M4 — provider installs and save-hook hardening (2026-12-04)

`b90fcd7c1` adds the real provider install path and closes the remaining Save
Sync races. RecompLauncher 1.0.3 declares `provider:install:custom` and
`provider:update:custom` jobs; the host downloads each release asset into the
existing install folder, verifies the declared byte size and SHA-256, extracts
with 7-Zip and reports byte progress. A paused provider job now pauses the
transfer instead of failing it. The post-exit Save Sync path is claimed once per
game session token and once per game inside a short watcher overlap window, so
the process watcher, emulator tracker and Recompilation session cannot create
duplicate backups or run provider hooks twice. Legacy migration failure keeps
the old manager active instead of retiring it without the user's choices, and
GNF Sync safety snapshots are protected from pruning and remote pulls through
the `hydra.saves` bridge. Only
`gg.gamesnotfound.sync` can activate the save-provider config; another SDK 4
save provider cannot inherit its folder, per-game choices or legacy retirement.

Verification: `typecheck` (node+web) exit 0; `test:sync` 35/35; focused
save-sync/plugin tests 19/19; extensions Node tests 23/23. Text Integrity passed;
Fork CI and Build were still running when this note was written. No packaged GUI,
live provider account or signed GNF Sync package was verified. Signing remains
blocked on `GNF_PLUGIN_PRIVATE_KEY`.

## Preserved unique work

These refs were archived by annotated tags before their branch names were
removed. The tags are on GitHub under `archive/*`:

| Archive tag                                      | Commit        | Unique work                                                                 |
| ------------------------------------------------ | ------------- | --------------------------------------------------------------------------- |
| `archive/gnf-beta.1`                             | `333dc8af6`   | Nine beta.1-only commits, including checksum/update fixes and UI glyph work |
| `archive/gnf-beta.2`                             | `427ae292e`   | Beta.2 branch head (also tagged `v1.0.0-beta.2`)                            |
| `archive/gnf-beta.3-head`                        | `b9b1a1937`   | Pre-maintenance beta.3/zip head (also promoted to main/development)         |
| `archive/diag-windows-tests`                     | `2e76a1168`   | Two diagnostic commits for Windows test annotations                         |
| `archive/upstream-sync-20261204`                 | `e9fbf3967`   | Latest upstream-sync merge line; not merged during maintenance              |
| `archive/codex-gnf-provider-ui`                  | `7dd0132bb`   | Merged Codex provider UI work                                               |
| `archive/codex-gnf-store-sdk`                    | `7aa97b955`   | Merged Codex store SDK work                                                 |
| `archive/chore-upstream-sync-4.4.2`              | `25915d9d4`   | Old upstream-sync branch head                                               |
| `archive/gnf-legacy-bridge`                      | `63d9b9c6b`   | Legacy bridge branch head                                                   |
| `archive/release-assets-itch-portable-preview-1` | `64520a7f3`   | Unique Linux portable preview asset commit                                  |
| `archive/recovery-provider`                      | `51e1afb18`   | Unique provider recovery fix                                                |
| `archive/recovery-final`                         | `795561c60`   | Recovery final reference                                                    |
| `archive/full-suite-followup`                    | `f3b09afdc`   | Full-suite follow-up head from a prunable worktree                          |
| `archive/recovery-base`                          | `a8a4bba7383` | Recovery-base worktree head                                                 |

The two old worktree registrations without a live directory were pruned. The
`/tmp/at427` worktree was removed after its only untracked content was verified
as reproducible `node_modules`. No stash existed in either repository.

In `gnf-extensions`, both older Codex branch heads were verified as ancestors of
`main`, then archived and removed. Their tags are
`archive/gnf-extensions-codex-provider` → `59070ed` and
`archive/gnf-extensions-codex-store-sdk` → `2681540`. Only `main` remains as an
extension branch.

A complete targeted recovery bundle is at
`exports/gnf-launcher-maintenance-2026-12-04.bundle`. It carries `main`,
`development`, the `maintenance-2026-12-04` checkpoint tag and all 14
`archive/*` tags with their annotated tag objects. `git bundle verify` reports
that it records complete history. `exports/gnf-launcher-refs-2026-12-04.txt`
records the exact branch, tag-object and commit IDs for auditing the bundle.
The extension repository is backed up in
`exports/gnf-extensions-main-2026-12-04.bundle`. The provider increment
bundle under `recovery/` remains recovery material. The complete bundle is
deliberately retained: the split alternative left six archive commits only on
GitHub. The canonical source of truth remains the remote refs.

## Release mapping

| Tag                | Release object          | Assets    | Notes                                                                                                                |
| ------------------ | ----------------------- | --------- | -------------------------------------------------------------------------------------------------------------------- |
| `v1.0.0-beta.6`    | Published prerelease    | 10        | **Current.** Windows setup/portable/blockmap/`beta.yml`/checksums; Linux AppImage/deb/rpm/`beta-linux.yml`/checksums |
| `v1.0.0-beta.5`    | No release object (404) | 0         | Intermediate tag; not a published version                                                                            |
| `v1.0.0-beta.4`    | No release object (404) | 0         | Intermediate tag; not a published version                                                                            |
| `v1.0.0-beta.3`    | Published prerelease    | 10        | Earlier published assets                                                                                             |
| `v1.0.0-beta.2`    | Published prerelease    | 10        | Earlier published assets                                                                                             |
| `v1.0.0-beta.1`    | Published prerelease    | 10        | First GNF release                                                                                                    |
| `mi-v4.4.2-mi.N`   | Published prereleases   | 5–10 each | Legacy migration line; preserve feeds and assets                                                                     |
| `v4.4.1-*preview*` | Published prereleases   | 0–2       | Legacy preview assets; preserve                                                                                      |

Release URLs redirect from the old repository name. Do not delete or rewrite a
tag, asset or manifest. Do not delete a referenced download.

## Workspace state

- Before maintenance: **2.0 GB** (about 1.7 GB launcher, 226 MB exports,
  3.7 MB root screenshots, 664 KB extensions).
- Validation peak: **4.7 GB** while the temporary clean clone and its
  dependencies existed; this was transient and is not part of the handoff.
- After cleanup: **1.5 GB** total. Launcher **741 MB** (source plus Git
  history), exports **739 MB** (the 513 MB complete recovery bundle, the 175 MB
  baseline bundle, source archive, CI logs and the extension bundle), extensions
  **768 KB**, root evidence/docs **3.7 MB**, recovery **292 KB**, helper `serve/`
  **64 KB**. `hydra/node_modules`, `hydra/out` and the validation clone are
  removed. The complete bundle restores every archived line locally instead of
  relying on GitHub retaining the archive tags.
- One active checkout per repository. The launcher is one worktree; the
  extensions repository is one checkout. The root `serve/` and `recovery/`
  directories are recovery inputs, not active checkouts.
- Temporary deploy keys used for the maintenance push were deleted after the
  final verified push. `.gnf-secrets/` is never read, committed or printed.

## Maintenance verification

M5 is **partial**, not complete: clean-clone dependency install and native
compile succeeded, but the Electron postinstall load check, packaged startup and
GUI flows cannot run on this runner without `libglib-2.0`/GTK.

- Current workspace: `yarn typecheck` exit 0, `yarn check:seams` 20/20,
  `yarn build` exit 0, `yarn format-check` clean, `git diff --check` clean.
- Clean clone of `a19d2ea95`: typecheck exit 0, seams 20/20, build exit 0,
  formatting clean, and targeted release/config tests **27/27 pass**.
- Clean-clone `yarn install --frozen-lockfile` linked dependencies and compiled
  the Rust addon. Its final postinstall check could not load Electron because
  this VM has no `libglib-2.0.so.0`/GUI libraries. That is an environment
  limitation, not a source failure; packaging/GUI were not re-run here.
- The last complete suite before maintenance was **3142 tests / 3126 pass / 0
  fail / 16 skipped**. The maintenance full-suite attempt exceeded the five-minute
  command cap with no failing assertion observed; it is not recorded as a pass.
- Upstream `1582ab849`: `git merge-tree` against `development` is **clean**;
  upstream is 8 commits beyond the merge base. No upstream merge was performed.
- New and old release URLs and assets return 200 through the rename; both
  `beta.yml` and `beta-linux.yml` use relative asset paths.
- Extensions: Node tests **11/11 pass**; all four signed packages verify against
  the publisher key and their index SHA-256. The signed package artifacts and
  versions were not changed.

Draft release notes for the candidate, including the five-check release gate and
the rollback statement, are at
[`docs/release-notes/1.0.0-beta.7.md`](../release-notes/1.0.0-beta.7.md). They
are preparation only: nothing there authorises publication.

## Next step

The launcher key ring and its owner tooling are complete on `development`. Do
not start over from an older branch and do not publish Beta.7 yet. The local
agent should follow `START_HERE.md` in order.

1. The owner generates the rotation key and commits only its public PEM to
   `gnf-extensions/keys/gg.gamesnotfound.extensions.2026.pem`; the private PEM
   goes to the `publisher-signing` environment secret `GNF_PLUGIN_PRIVATE_KEY`. Follow
   [`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md).
2. Mark the original key `legacy`, add the new key as the only `active` key,
   run the fail-closed workflow once with a throwaway package, then sign
   `gg.gamesnotfound.sync` 1.0.0.
3. Install that signed package and run the five manual acceptance checks in
   [`BETA7_TESTING.md`](./BETA7_TESTING.md) on Linux and Windows.
4. Only then promote the branch deliberately. Never force `main`, never replace
   existing release assets, and keep the key-ring launcher available before any
   package signed with the new key.
5. Read this file, `ROADMAP.md` and `CHECKPOINTS.md`; run the checkpoint checks
   in `AGENTS.md`; use `docs/UPSTREAM_SYNC.md` for upstream merges.

## Open blockers

- No Electron display server or GUI libraries in this workspace: packaged GUI
  click-through, live store sign-in and live provider installs are not verified
  here. A clean-clone postinstall cannot run Electron's native-addon load check.
- GOG interactive sign-in/download/install, RecompLauncher catalogue/install,
  two-PC Save Sync and the optional GNF Sync plugin remain partial/planned.
- Windows builds are unsigned.
- The latest upstream-sync line is preserved by tag but not merged; Beta.7 must
  decide the upstream merge deliberately.
- GNF surfaces, the shared dialog shell and the game-options rail are
  token-only, but upstream Hydra components outside those (e.g. some account
  and chat panels) still carry literal colours; do not claim full theme parity
  for screens GNF has not tokenised.

## Packaged Beta.7 validation (2026-12-05)

The validated historical package source was consolidated `development` at
`6b7b59532`; the retained Windows candidate source is `095409251`, and the
retained Linux packages come from CI at `720db4f8e`.
Linux run
[`47496205139`](https://github.com/kidseib/gnf-launcher/actions/runs/47496205139)
built the AppImage, deb and rpm and passed all three runtime smoke tests;
Windows run
[`47496207036`](https://github.com/kidseib/gnf-launcher/actions/runs/47496207036)
built the portable EXE and passed the packaged portable check. Both publish jobs
were skipped. Fork CI and the Ubuntu/Windows Build workflows also passed at this
merge commit. See [`BETA7_TESTING.md`](./BETA7_TESTING.md) for links, checksums
and manual acceptance checks.

The final AppImage also passed all 13 packaged-runtime smoke checks under Xvfb
with `--disable-dev-shm-usage` and rendered `v1.0.0-beta.7`. An earlier AppImage
from `db3cf3e22` passed a headless lifecycle run:

- GNF Sync installed, verified, activated as the save provider, disabled,
  re-enabled, uninstalled and reinstalled with its per-game settings restored;
- installing GNF Sync left global and per-game synchronization off;
- disabling the provider kept `legacyRetired=true`, so Hydra Cloud did not
  silently resume;
- Hydra Services off blocked the official API with `Hydra Services is
disabled`, and turning it back on restored the API;
- the official signed itch.io 1.0.1 package installed with
  `publisherKeyId=gg.gamesnotfound.extensions`.

The GNF Sync package in that lifecycle run used a throwaway local test key
trusted only inside the temporary profile. It is not an official signature. The official 2026 key is now configured and has signed all three provider
archives; GNF Sync and RecompLauncher are the two indexed updates, while GOG
0.2.0 is retained as an archive because bundled 0.3.0 supersedes it. This earlier
test-key run remains historical evidence only. Do not publish Beta.7 or the
test-signed package.

The approved key-ring implementation and owner setup steps are in
[`BETA7_KEY_ROTATION.md`](./BETA7_KEY_ROTATION.md) and
[`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md). No release asset
or `main` branch was changed. Extensions `main` is at `483b796`.

Windows packaged evidence now exists. The Beta.7 candidate EXE was run on the
owner's Windows PC with **13/13** packaged-runtime checks and the portable
verification passing (see [`BETA7_TESTING.md`](./BETA7_TESTING.md)). It is still
automated CDP verification, not a human click-through, so the five manual
acceptance checks remain the release gate.

## Local Windows development environment (2026-12-05)

The owner's PC had no Node.js, Yarn, Rust or MSVC installed. The local
environment is deliberately portable and repo-clean:

- Node.js **22.21.0** and Yarn **1.22.22** live in a workspace-level
  `tools/node22` folder beside the clones — not in the system PATH and not
  inside either repository. Put `tools/node22` first on `PATH` before running
  any `yarn` command.
- Dependencies are installed with
  `yarn install --frozen-lockfile --ignore-scripts`. The lockfile is preserved;
  do not upgrade dependencies to make a build pass.
- Verified locally: `yarn typecheck:node` and `yarn typecheck:web` exit 0,
  `yarn build` produces `out/main`, `out/preload` and `out/renderer`,
  `yarn check:seams` 22/22, `yarn test:sync` 51/51, and the extensions Node
  tests 24/24 via `node --test tests/*.test.cjs` (there is no package.json in
  `gnf-extensions`).
- Git push access to both repositories is confirmed through Git Credential
  Manager. `git ls-remote` succeeding proves read access only; verify writes
  with a throwaway ref before assuming a checkpoint was published.

Gap: `postinstall` builds the Rust `hydra-native` addon and needs Cargo plus MSVC,
neither of which is installed. Source work, tests, typecheck and the renderer
build are unaffected. This PC can still produce the packaged Windows candidate
by reusing the unchanged CI-built native input (see the 2026-12-06 section
below); a completely clean checkout must install Rust and MSVC for
`build:native` before running the packaged build script.

## RecompLauncher native install — 2026-12-05

GNF installs and updates the RecompLauncher application itself; the existing
library import (`recomplauncher-library.ts`) is unchanged and still reads
`library.json` from RecompLauncher's own data folder.

- `src/main/services/recomplauncher/recomplauncher-release.ts` (pure): resolves
  `https://api.github.com/repos/elripalda/RecompLauncher/releases`, picks the
  one installable asset per system (Windows `_x64-setup.exe`, Linux x86_64
  `_amd64.AppImage`, nothing for macOS/arm64), reads the `sha256:` digest, and
  compares versions with prerelease ordering because every release is a beta.
- `src/main/services/recomplauncher/recomplauncher-app.ts`: download → SHA-256
  → extract into `staging-<version>` → rename the old install aside → rename
  staging into place → write `gnf-recomplauncher.json`. Any failure removes the
  staging folder and leaves the previous install, plus maps to a sentence
  (`describeRecompLauncherInstallError`).
- `recomplauncher-app-manager.ts` wires axios/`downloadToFile`, `SevenZip` and
  `SystemPath.getPath("userData")` (`recomplauncher/` for the install,
  `recomplauncher-downloads/` for scratch), caches the release check for 10
  minutes and emits progress.
- IPC: `getRecompLauncherAppStatus`, `installRecompLauncherApp`,
  `isRecompLauncherAppInstalling`, `on-recomplauncher-app-progress`. UI:
  `pages/settings/recomplauncher-app-section.tsx` in Settings → Integrations.
- RecompLauncher ships only an NSIS installer on Windows, so GNF unpacks the
  payload with the bundled 7-Zip instead of running it: the install stays
  portable, has no registry entries or shortcuts, and can be swapped atomically.
  macOS is refused with a sentence until a dmg path exists.
- Offline tests: `src/main/services/recomplauncher/recomplauncher-app.test.ts`
  (**9/9**: asset selection, beta ordering, install, update, checksum mismatch,
  missing executable, status, error sentences).
- Packaged proof: `tools/_gnf-recomp-install.mjs` (**14/14** on CI
  `47518809340`, EXE `7015654887149b85…`). Observed: install of
  `0.95.0-beta.1` in ~3.5 s, `recomplauncher.exe` 39,602,176 bytes, the build
  starts (window title `RecompLauncher`), a seeded `0.90.0-beta.70` record
  flips to update-available, and the update replaces the folder and advances the
  record. `tools/_shots/10-…`/`11-…` are the plain and themed screenshots.
- The harness clicks the settings rail button
  (`.settings__sidebar-button`), not the first `Integrations` button: the global
  nav has the same label. A `textContent` leading newline also means card
  matching must use `trim().startsWith(...)`.
- Not verified: an update from a genuinely older **published** build (the
  packaged run simulates it by writing an older version into the install
  record), and the Linux AppImage install path (no Linux desktop here).

## Tester readiness — 2026-12-05

A fresh profile is now usable without the owner's key:

- `gnf-extensions` `main` `685041d` publishes itch.io, RecompLauncher and GOG as
  the default index; the "Example catalogue" demo entry is gone.
- The Extensions browser labels an entry older than the bundled build as
  `Bundled <version> is newer` and disables it
  (`src/renderer/src/pages/settings/settings-plugins.tsx`, using
  `comparePluginVersions` from `@shared`). RecompLauncher and GOG are both in
  that state against the signed index, so only itch.io installs from the
  catalogue as a real upgrade.
- GNF surfaces are token-only: `--gnf-*` definitions live in
  `src/renderer/src/scss/gnf.scss`, and `rgba()` literals are expressed as
  `color-mix(in srgb, var(--gnf-*) N%, transparent)`.
- Dialog chrome is tokenised too. `--gnf-shell-bg/-deep/-text/-title/-border`
  default to the old neutral values, and `components/modal/modal.scss` plus the
  game-options rail and tabs read them, so a recolouring theme covers the Save
  Sync dialog. Verified with `tools/_gnf-visual-pass.mjs` (8/8) on the packaged
  build `47515696774`; screenshots land in `tools/_shots` (`GNF_APP` selects
  the EXE, default `tools/_pkg`).
- Provider setup shows real state: `hasPluginProviderCredential
(pluginId, providerId)` never returns the secret, only whether one is stored,
  and `settings-context-integrations.tsx` renders `Needs an API key` until then.
  The itch.io panel links to its key page, lists the steps and explains
  `itch/not-authenticated` in plain language. A live import still needs a real
  itch.io key, which this workspace does not have.

Re-verify with a packaged EXE (CI artifact of `windows-portable-preview.yml`):

```bash
GNF_APP=/path/to/gnf-launcher-1.0.0-beta.7-portable.exe \
  node tools/_gnf-tester-ready.mjs
```

The harness launches on a scratch profile, drives `window.electron` and the
Settings UI, and always closes the launcher tree and deletes the profile.
`docs/development/OWNER-ACTIONS-beta7.md` is the ready-to-send owner brief.

## GOG account and installs — 2026-12-05

GOG is no longer catalogue-only. Three pieces, all in this repo:

- **Native account + installs** (`src/main/services/gog/`): `gog-api.ts` (auth URL,
  code exchange, refresh, user data, owned-release paging, installer selection
  and the `downlink` → signed-URL exchange), `gog-session.ts` (encrypted
  `session.bin` behind an injected cipher — the Electron wiring is
  `safeStorage`), `gog-install.ts` (download → SHA-256 → 7-Zip staging → swap,
  records in `<userData>/gog/installs.json`), `gog-manager.ts` (axios wiring,
  token refresh, library cache, provider progress).
- **Host bridge**: `integration:gog` permission plus
  `hydra.integrations.gog.{connected,library,install,uninstall}` in
  `plugin-bootstrap.ts`. `plugin-service.ts` runs the downloads, so plugin code
  never receives a token, a signed URL or a filesystem handle.
- **Bundled provider** (`resources/plugins/gog-provider`, v0.3.0): declares
  `launch/install/update/uninstall` + jobs and delegates to the bridge. It is
  `trust: bundled`, so changing it needs no publisher key.
- **UI**: `gog-account-section.tsx` in Settings → Integrations (sign in, paste
  code, sync, per-game Install/Update/Uninstall, Disconnect). Play on an
  uninstalled custom-provider game runs the provider `install` action
  (`events/library/open-game.ts`).

### Fixture mode

`GNF_GOG_FIXTURE_BASE` points every GOG origin (auth/embed/api/library) at one
base URL; `startGogSignIn` then skips `shell.openExternal` so no browser window
appears. No normal launch sets it. `tools/_gnf-gog-fixture.mjs` serves
GOG-shaped auth/token/user/library/product/downlink responses plus real ZIP
builds, and can flip its build version or tamper with the bytes.

```bash
node tools/_gnf-gog.mjs          # GNF_APP overrides the EXE path
```

### Verified

`tools/_gnf-gog.mjs` on the packaged Beta.7 build: sign-in → connected as the
fixture account, no plain-text token anywhere in the profile, library import,
install with the declared SHA-256, the installed executable runs, update
advances the build, a tampered download fails with a sentence and leaves the old
build byte-identical, uninstall removes only that game, and the card (plain and
under a custom theme) shows the account and per-game state. Offline tests:
`src/main/services/gog/*.test.ts` (28) and
`src/main/services/plugins/bundled-gog-provider.test.ts` (8).

### Open

- A live GOG account still has to be used once by the owner: sign-in, library
  sync and one real installer download are unverified against production GOG
  (no credentials here).
- Only Windows builds install; macOS/Linux GOG payloads are refused with a
  sentence instead of half-installing.
- GOG's production installer metadata may not carry a SHA-256 (it publishes
  MD5/manifests instead). The installer is then refused as unverifiable rather
  than installed unverified — the honest default, but it means the live download
  path needs confirming with a real account.

## itch.io account and installs — 2026-12-05

itch.io is no longer a key-paste form that dead-ends at `itch://install`. It
reuses the existing pieces and adds the missing account/install spine:

- **Reused**: `itch-credentials.ts` (safeStorage cipher, the same encryption
  path GOG's `session.bin` uses), the bundled `org.hydra.itch` plugin identity,
  the `integration:itch` permission and host bridge, the shared staged-install
  engine, the Settings → Integrations card pattern and the fixture/harness
  approach proven for GOG.
- **New** (`src/main/services/itch/itch-api.ts`): key validation via
  `GET /profile`, owned-library paging via `/profile/owned-keys`, upload
  selection via `/games/{id}/uploads` and signed downloads via
  `/uploads/{id}/download`. itch publishes no archive hash, so the honest
  integrity check is the exact byte size itch declares; a mismatch is refused
  before anything is unpacked.
- **New** (`itch-manager.ts`): encrypted connect/disconnect, a cached identity
  in `<userData>/itch/account.json` (username, count, last sync — no key),
  library reads merged with install records in
  `<userData>/itch/installs.json`, and install/update/uninstall through the
  staged engine.
- **Shared engine** (`src/main/services/staged-install/engine.ts`): download →
  size check → SHA-256 (when the store publishes one) → 7-Zip staging →
  executable discovery → swap. GOG's `gog-install.ts` is now a thin wrapper over
  it, so both providers prove the same guarantees with one implementation.
- **Host bridge**: `hydra.integrations.itch.{connected,owned,install,uninstall}`
  in `plugin-bootstrap.ts`, served by `plugin-service.ts`. The plugin never sees
  the key, a signed URL or a filesystem handle.
- **Bundled provider** (`resources/plugins/itch-provider`, v2.0.0, SDK 3):
  declares `launch/install/update/uninstall` + jobs and delegates to the bridge.
  It is `trust: bundled`, so no publisher key is needed.
- **UI** (`itch-account-section.tsx`): one action — "Connect itch.io" opens
  itch's API-keys page and reveals a single paste field; the key is validated
  before it is stored, and the card then shows `Connected as <username>`, the
  owned-game count, per-game Install/Update/Uninstall with the on-disk build and
  Disconnect. A key stored by an earlier GNF build is picked up and revalidated on
  open, so an existing setup needs no re-paste.

### Failure sentences

Missing key, invalid key, revoked key, offline, rate-limited, unreadable
response, no upload, unsupported platform, not owned, already installed, size
mismatch, no runnable file and write-permission errors each map to one
actionable sentence. A failed install or update leaves the previous build
byte-identical because the unpack happens in a sibling staging folder and the
swap is the last step.

### Fixture mode

`GNF_ITCH_FIXTURE_BASE` points the itch API at one base URL; no normal launch
sets it. `tools/_gnf-itch-fixture.mjs` serves `/profile`, `/profile/owned-keys`,
`/games/{id}/uploads`, `/uploads/{id}/download` and real ZIP builds, and can flip
the upload version, tamper with the bytes, revoke the key or stop serving.

```bash
node tools/_gnf-itch.mjs        # GNF_APP overrides the EXE path
```

### Verified

`tools/_gnf-itch.mjs` on the unpacked Windows Beta.7 build (`dist/win-unpacked`,
electron-builder `--dir`, unsigned), under a disposable profile:
**19/19 checks** — not-connected start, rejected key sentence, connect as
`fixture-player` with 2 owned games, no plain-text key anywhere in the profile,
library import with honest not-installed state, install with the declared size
and a runnable executable, update to the newer upload, tampered download refused
with the old build byte-identical, revoked-key sentence, the card showing the
account/count/build (screenshots `tools/_shots/22-itch-connected.png` and
`23-itch-connected-theme.png`), the card recolouring under a custom theme,
disconnect clearing the credential, uninstall removing only its folder, logs
naming neither the key nor a raw error, and the offline sentence. Offline:
`src/main/services/itch/*.test.ts` + `itch-flow.test.ts`,
`src/main/services/gog/*.test.ts` and
`src/main/services/plugins/bundled-{gog,itch}-provider.test.ts` — **71/71**.

### Open

- A live itch.io key still has to be used once by the owner. The API shapes
  above follow itch's documented v2 endpoints; they are proven against the
  fixture, not against production itch.io.
- Windows-only installs, matching GOG.
- itch uploads are build-timestamped, not semver, so the card reports the upload
  date as the build.

## One card per provider + portable packaging — 2026-12-05

**The duplicate.** Settings → Integrations rendered the native GOG/itch.io
cards _and_ the provider rows of the bundled packages that power them
(`gg.gamesnotfound.gog`, `org.hydra.itch`, `gg.gamesnotfound.recomplauncher`),
because `listPluginIntegrationProviders` listed every installed plugin's
declared providers. Those rows also read "Waiting for plugin host": the host
starts lazily on first use, so `activeProviders` is empty for an idle plugin,
which made a working integration look broken.

**The fix.** `src/shared/plugins/integrations.ts` now owns
`NATIVE_CARD_PLUGIN_IDS` + `hasNativeIntegrationCard()` and skips those
first-party packages in the Integrations list; their native cards drive the same
providers (the GOG/itch cards call `runProviderAction` on those exact plugin
ids, and the RecompLauncher section owns its own detection). The packages are
still seeded, installed, enabled and loaded — only the duplicate row is skipped,
so third-party providers (including a third-party package declaring the same
shop) are unaffected. `settings-context-integrations.tsx` also replaced the
permanent "Waiting for plugin host" status with an actionable
"Plugin host has not loaded this provider — open Plugins and reload it".

**Tests.** `src/shared/plugins/integrations.test.ts` gains
"a provider with a native card is never listed twice" (bundled GOG + bundled
itch + bundled RecompLauncher + one third-party catalogue plugin → only the
third-party provider is listed, and `hasNativeIntegrationCard` is true only for
the bundled ids) and the provider-listing/credential tests now use a
third-party id, so a regression that re-lists a native-backed package fails.

**Portable packaging (historical).** At that point `cargo` was absent here, so
`yarn build:win:portable` (which runs `build:native`) could not run. The later
2026-12-06 pass built the portable with the unchanged CI native input and fixed
the ASAR truncation; see the section at the end of this file. The portable
target itself does not need it: the repo carries
`hydra-native/hydra-native.node`, so
`npx electron-vite build && npx electron-builder --win portable --publish never`
produces `dist/gnf-launcher-1.0.0-beta.7-portable.exe` (213,799,777 bytes,
sha256 `e09b8877…1dc1359`, unsigned). `tools/_gnf-portable-smoke.mjs` runs that
EXE from a disposable profile against the itch fixture: **5/5** — it launches and
answers IPC, connects the account, and Integrations shows exactly one card for
GOG, itch.io and RecompLauncher with no "Waiting for plugin host" text
(`tools/_shots/24-portable-single-cards.png`). Provider/plugin suites:
**98/98** (shared integrations, bundled GOG/itch providers, plugin service, itch
and GOG services).

## Unified hub + animated Midnight theme — 2026-12-05

**Why.** Beta.7 looked like a game launcher only after you opened a page: Home
said nothing about the profile, and the theme was flat. This pass makes Home the
operations surface and gives the Midnight theme motion that any user theme
recolours.

**Ambient backdrop.** `components/ambient-backdrop/` mounts once in the app
shell inside `<article class="container">` (before the update header). Three
colour fields drift on 44–68 s loops, a wide aurora ribbon crosses the top, a
faint starfield twinkles and a slow sheen passes behind the content. Every
colour is a `--gnf-*` token, so a custom theme recolours it without touching the
component. Because the featured card covers the top of the backdrop, the card
itself carries a 2 px slow conic-gradient edge (`hero.scss`,
`--gnf-hero-angle`), so the animated theme is visible on Home even at rest. The
fields use gradient falloff instead of `filter: blur()`, so the
animation stays on the compositor; the layer is `pointer-events: none`,
`aria-hidden`, `contain: paint`, and the stylesheet's
`prefers-reduced-motion: reduce` rule sets every animation to `none` (all
motion lives in CSS; the component is markup only). To let the layer sit between
the painted background and the scrolling content, `app.scss` moved
`--gnf-content-bg` from `.container__content` to `.container`, gave the
content `position: relative; z-index: 1`, and the update sub-header
`z-index: 2` so it stays above the layer.

**Home hub strip.** `pages/home/home-hub.tsx` renders under the hero:

- library and installed counts from `useLibrary()` / `isGameInstalled`;
- GOG, itch.io and RecompLauncher chips, each status read started in its own
  `useAsyncState` effect. GOG/itch use their existing IPC; RecompLauncher now
  calls the new local-only `getRecompLauncherInstalledStatus` (IPC → manager
  reads the install record, no GitHub request), so Home can never sit on the
  release check's 20 s timeout;
- the live download queue through `summarizeDownloads`
  (`src/shared/download-summary.ts`): active/waiting count and average 0–100
  progress, or "No downloads running";
- enabled/total plugins from `useInstalledPlugins()`;
- save-sync ownership from `getUserPreferences().saveSyncFolderPath`
  ("Sync folder set" / "Sync off" / "Sync unavailable");
- provider chips, the ready pill, the plugin pill, the download pill and the
  sync pill are buttons that deep-link to `/settings?tab=integrations`,
  `/settings?tab=plugins`, `/downloads` (the existing `tab` handling in
  `settings.context.tsx`). The sync pill's title names Extensions as its target,
  since that is where the GNF Sync plugin is configured. There is no duplicated
  Library/Catalogue/Settings action row; the sidebar already owns navigation.

Hub copy lives in the `home` namespace of `src/locales/en/translation.json`
(`hub_*` keys) with i18next's English fallback; the 35 other locales show these
labels in English until they are translated. Wording and state logic are
`src/shared/hub-summary.ts` (`summarizeHub`), pure and covered by
`hub-summary.test.ts` (5 tests). Provider details are structured states
(`loading`, `unavailable`, `signed_out`, `connected`, `username`,
`not_supported`, `not_installed`, `version`), so the component localises them
and a failed IPC read shows a dashed neutral `Unavailable` chip rather than a
warning-styled one that tells the user to sign in. A provider still loading says `Checking…` while the rest of the strip is
usable. `download-summary.test.ts` covers the filter, the average, clamping and
unusable progress values (4 tests).

**Verification.**

- `typecheck` node+web exit 0; `electron-vite build` exit 0; repo-wide Prettier
  clean; `validate:config`, `check:custom-seams` (22 seams) and
  `check-release-channel` pass.
- Offline: `hub-summary` 5/5, `download-summary` 4/4, shared integrations
  11/11, plugin service 16/16, RecompLauncher app/library 14/14.
- `tools/_gnf-hub-visual.mjs` (built app, disposable profile): **10/10** — layer
  mounted behind content with three orbs, the aurora and a running 52 s
  animation and the hero's running gradient edge, content at `z-index: 1`, hub
  chips and four pills
  (ready/plugins/downloads/sync) present, hero intact, the strip fits an
  820×700 window with no horizontal overflow, a custom palette recolours the
  layer, reduced motion stops every animation, a provider chip opens the
  Integrations tab with 6 cards, the layer survives page navigation, and Home
  re-renders on return. Screenshots `tools/_shots/25-home-hub-ambient.png` and
  `26-custom-theme-ambient.png` (viewed).
- Portable EXE rebuilt and verified: 213,805,681 bytes, SHA-256
  `3315deaef9c92dfceb2d8371b9db3ee8a922515e1555e2c25331549fce726a0c`,
  unsigned; **6/6** `tools/_gnf-portable-smoke.mjs` on a disposable profile —
  launch + IPC, ambient layer + hub strip with four pills in the packaged Home,
  itch.io fixture connect, exactly one GOG/itch/RecompLauncher card, no
  "Waiting for plugin host", all three cards real; screenshot
  `tools/_shots/27-portable-hub-ambient.png`. Post-exit credential scan clean;
  harness leaves 0 launcher processes and 0 temp profiles.

**Packaging note.** The default `maximum` compression fails intermittently in
the NSIS `7za` archive step on this machine with `The system cannot find the
file specified` (the same command succeeds by hand, and `--dir` packaging is
fine). `npx electron-builder --win portable --publish never
--config.compression=normal` succeeds and produces essentially the same size
(213,805,681 bytes for this pass). Use `compression=normal` for local portable
builds.

## RecompLauncher lifecycle — 2026-12-05

**Why.** RecompLauncher was installable but not removable, and a copy the user
already had was invisible: GNF would offer to install a second one beside it.
This pass makes it an app-managed component with a complete, reversible
lifecycle.

**State model.** `RecompLauncherAppStatus.source` is `managed`, `external` or
`null`. `installedVersion` is only ever set for the managed copy, so a failed
or stale read can never claim "installed". `RecompLauncherInstalledStatus.external`
is the local-only flag Home uses; it adds no network call.

**Managed lifecycle.** The Integrations card installs the latest published
release into `<userData>/recomplauncher`, checks the SHA-256, stages before
swapping and records the version in `gnf-recomplauncher.json`. Update reuses the
same atomic installer. Remove is two-step, deletes only a folder that contains
GNF's record (the record, not the executable, is the ownership proof, so a
broken install is still removable), and clears `recomplauncher-downloads`.
Install and remove share one operation lock.

**External installs.** `findRecompLauncherExternalInstall` checks
`RECOMPLAUNCHER_APP_DIR` (explicit override, used by portable setups and the
lifecycle test) or, without it, the Windows uninstall registry (custom folders
from RecompLauncher's own installer, with `DisplayVersion`) and the usual
per-user and Program Files folders.
A found copy is used as-is: the card says "Installed outside GNF" (with its
version and whether a newer release exists when the registry provides one),
offers no Install/Remove action, and `installLatestRecompLauncher` refuses with
`recomplauncher/external-install` before downloading anything. GNF never writes
into that folder. The Home chip says "Installed outside GNF" and counts it as
ready.

**Failure behaviour.** Release-check failures keep the previous status and
surface `releaseError`, and the card says "latest not checked" instead of
falsely claiming Up to date. A failed read clears the status to "State
unavailable" rather than leaving a stale Installed badge. Install/download
failures leave the last good install untouched, show the sentence from
`describeRecompLauncherInstallError` and re-read the real state. The Check for
releases button stays enabled, so all of these are recoverable without
restarting. A managed folder whose executable disappears is reported as
damaged and can still be removed, because the ownership record survives it.

**Offline verification seam.** `GNF_RECOMPLAUNCHER_RELEASES_URL` overrides the
GitHub releases endpoint for deterministic tests. `RECOMPLAUNCHER_APP_DIR`
overrides external detection. Neither changes install paths: writes stay under
`userData`.

**Verification.** `tools/_gnf-recompl-lifecycle.mjs` runs the built app (and the
portable EXE) in two disposable profiles against a local HTTP fixture (two
versions, zips with a `recomplauncher.exe`, SHA-256 digests): **15/15** — install v0.96.0-beta.1,
Home chip updates, update-available detection for beta.2, update, Home chip
advances, release-check 503 is recoverable, two-step remove returns to Not
installed, Home chip drops back, a failed download installs nothing and a retry
succeeds, a damaged managed copy is reported and removable, a fixture external
copy is detected with Open but no Install/Remove buttons and its tree is
byte-identical afterwards, the owner's real profile is untouched and nothing is
written outside the disposable profile. Unit tests cover external detection and
version, registry parsing, record-only removal, external-install messaging,
damaged status and the hub chip (**23/23** across `recomplauncher-app.test.ts`,
`recomplauncher-external.test.ts` and `hub-summary.test.ts`).
Typecheck node+web, `electron-vite build` and Prettier all pass. The rebuilt
portable EXE (213,807,965 bytes, SHA-256
`d03d6aa1052f2268048b9abe7848befcb1b4ce585227a0b028885212763f4187`, unsigned)
passed the same 15/15 lifecycle run and the 6/6 portable smoke; an earlier
portable build failed with an ASAR integrity violation and was rebuilt, so do
not reuse a portable artifact without launching it once.

Also fixed after an independent audit: the ownership record is written into
staging before the atomic swap, and a regressed release feed cannot downgrade a
managed install. `openRecompLauncherApp` launches the resolved managed or
external executable.

**Not verified.** The real GitHub release endpoint and a real RecompLauncher
installer payload were not used in this pass; only local fixtures. Registry
parsing is unit-tested, but discovery of an actual system-wide install and a
human click-through (including the Open action) were not exercised.

## GOG first-class provider — 2026-12-05

**Why.** The account and installer services existed, but the first install still
used the generic provider default, which is the user's real Downloads folder,
and a rejected token refresh either cleared the account silently or left a
stale "Connected" reading. That fails the managed-location and honest-state
requirements for a first-class provider.

**Managed location.** Every GOG build now lives under
`<userData>/gog/installs/<productId>` (`getGogInstallRoot` /
`getGogInstallDestination`). `installGogProduct` refuses any destination outside
that root with `gog/managed-folder`, and `readGogInstallRecords` drops stored
records whose `installFolder` is not a descendant of it, so a hand-edited or
migrated record can never make uninstall delete an unrelated folder. An update
reuses the folder already recorded for the game; it does not move it. Downloads
and staging stay in `<userData>/gog/downloads` and the record file remains
`<userData>/gog/installs.json`.

**Honest account states.** `GogAccountStatus` now carries
`state: "connected" | "expired" | "signed-out" | "error"` in addition to
`connected`. `getGogAccountStatus` refreshes an expired token; only a GOG
rejection (401/403, or the 400 `invalid_grant` a refresh gets) clears the
session, while a network/5xx failure returns `error` and keeps the encrypted
credentials so Retry can recover. A rejected refresh writes `expiredAt` into
`gog/state.json`, so the Settings card still says `Session expired — sign in
again` after a reload instead of falling back to `Not connected`; a successful
sign-in, manual disconnect or library read clears it. The card shows
`GOG could not be reached` with a Retry button for the recoverable state, and a
failed library read is surfaced instead of rendering an empty owned library
under a connected heading. Home renders the `error` state as neutral
Unavailable, not as a sign-in prompt.

**Verification seam.** `tools/_gnf-gog-fixture.mjs` now also controls token
expiry and the refresh answer (`ok`, `reject`, `offline`). No production launch
reads them. The harness (`tools/_gnf-gog.mjs`) drives the real IPC on the
packaged portable EXE in a disposable profile and asserts: sign-in URL and code,
encrypted session, no plaintext token anywhere, two-game sync, Play on an
uninstalled game installing in the managed folder, the GOG card's first install
with a runnable EXE, update detection/update, checksum failure leaving the old
build byte-identical, removal, offline error + visible Retry + recovery, and a
rejected refresh showing the expired card after reload. It also snapshots the
real `%APPDATA%/GNFLauncher` tree and the real Downloads fixture path and
asserts neither changed.

**Play and stale installs.** `open-game.ts` resolves the GOG product id from the
provider library key and passes `getGogInstallDestination` for a first install, so
Play uses the same managed root as the card. Every record must point at exactly
`<root>/<productId>` (not merely a descendant), and its executable must be
inside that folder; `getGogLibraryEntries` checks both before reporting
Installed, so an install deleted outside GNF shows Not installed instead of a
stale badge. A 401 on the owned library (with a clock-valid token) clears the
session and records the expiry for the honest status, Sync refreshes the card
after a failed read, and Retry clears a previous red read error. A 404 or
malformed refresh response stays a recoverable read error rather than signing
the account out. `lastSyncedAt` is only written by a real network sync, not a
cached library read.

**Verification.** Packaged portable EXE (213,810,262 bytes, SHA-256
`dbb5da5e6e56ec363c53d6c47d49fc5e5c096744c857fb7dfd5ac72d88a3746f`, unsigned)
on a disposable profile: **33/33** harness checks. It also proves the GOG games
appear in both `getLibrary()` and the Library page, a cached read leaves
`lastSyncedAt` unchanged while a real sync advances it, and a clock-valid token
rejected with 401 by the owned-library endpoint flips the card to Session
expired with a Sign in action. Offline GOG/provider/shared suites **41/41**;
typecheck node+web exit 0; `electron-vite build` exit 0; Prettier clean. Real
launcher profile (`%APPDATA%/GNFLauncher`) existed before and after with an
identical file-size/mtime snapshot; the real Downloads fixture path was
untouched.
**Not verified:** a live GOG account (no owner credentials used), a human
click-through, and macOS/Linux payloads (refused by design). The EXE is
unsigned and is not a release artifact; remove `dist/` when done.

## External Beta.7 candidate pass — 2026-12-05

This earlier candidate-staging pass resumes from `development` at `720db4f8e`;
it does not repeat the
publisher rotation or the earlier packaged audits.

- Both GitHub repositories now have GNF/GamesNotFound topics and the extensions
  repository points its homepage at the launcher README. Repository names,
  history, releases, redirects, secrets, signing environments and legacy
  identifiers were not changed.
- The official 2026-signed GNF Sync 1.0.0 and RecompLauncher 1.0.3 updates are
  staged in `gnf-extensions/index-beta.7.json`; all three archives, including
  GOG 0.2.0, are retained in `staging-beta7/`. GOG 0.2.0 is not indexed because
  bundled GOG 0.3.0 supersedes it. The default `index.json` is deliberately
  unchanged; the staged index is for review and packaged testing, not
  publication.
- `scripts/portable-temp-cleanup.mjs` and its tests fix the repeated orphaned
  `%TEMP%` extraction directories left when a portable smoke harness force-stops
  the launcher. Cleanup is limited to launcher-bearing directories created after
  the harness snapshot; existing copies and user profiles are untouched.
- The candidate README, roadmap, handoff and start page distinguish the
  published Beta.6 line from the unpublished Beta.7 candidate. Release notes
  retain the five manual acceptance checks and rollback statement.
- **Release gate:** the retained candidate is
  `release-candidate/beta.7/`; see
  [`BETA7_CANDIDATE.md`](BETA7_CANDIDATE.md) for exact refs, checksums and the
  **10/10** Windows signed-provider lifecycle. Run the five manual checks on
  Windows and Linux where possible, and obtain owner approval before promoting
  the default index or publishing any asset. No live-account or two-PC
  compatibility is claimed.

## Local Windows ASAR fix and verified candidate — 2026-12-06

**Why.** A local `electron-builder` Windows package could fail at launch with
`ASAR Integrity Violation: got a hash mismatch`. The retained
`release-candidate/` tree and previous local `dist-local/` output were inside
the project and were not excluded by `files`, so a local `app.asar` grew to
about 1.2 GB instead of the CI-sized 300 MB. Electron-builder's ASAR writer
returns before its output stream has flushed; a fast local build could exit
with the tail of `app.asar` still unwritten. The packaged `package.json` then
had a valid header hash but corrupt packed bytes (the observed `96a2…` vs
`f501…`), which Electron rejects at startup.

**Fix.** `files` now excludes `release-candidate/**`, `dist/**` and
`dist-local/**` (and transient logs). `scripts/verify-app-asar.cjs` waits in
`afterPack` for the declared archive size and verifies every packed-file
integrity hash, so packaging cannot finish on a partial ASAR.
`scripts/assert-packaged-launch.cjs` runs after the local portable build,
checks the executable's embedded header hash and packed files, and launches the
app with a disposable profile; it fails the build on an ASAR violation or a
missing renderer. The fuses (`enableEmbeddedAsarIntegrityValidation`,
`onlyLoadAppFromAsar`), signing configuration and CI workflow were not changed.

**Verification.** Local portable `217,396,248` bytes, SHA-256
`e571fade4a87942804ca8f815522d210dfeaf94c8af2450dc8c1a349892a8e4c`;
`app.asar` 30,890 files / 300,096,876 bytes with 0 integrity mismatches. The
post-build assertion opened a renderer for both `win-unpacked` and the actual
portable wrapper, a deliberately truncated archive made it exit **1**, and the
portable signed-provider lifecycle passed **10/10**. The host has no
Rust toolchain; `hydra-native.node` and its VC DLLs were reused from the CI
artifact after confirming `native/` is unchanged from `720db4f8e`. Linux
runtime execution and the five manual acceptance checks remain unperformed.

**CI build-path evidence.** GitHub Actions `Release (Windows)` run
[`47601769239`](https://github.com/kidseib/gnf-launcher/actions/runs/47601769239)
on `development` at `2d8d8c2b0` completed **success** for `workflow_dispatch`.
Its build step ran `yarn build:win --publish never`; the log shows
`node scripts/build-win.cjs --publish never`, then
`[build-win] electron-builder --win --publish never`, then a passing packaged
launch assertion. The unpacked, portable and installed runtime smokes passed
13/13 each, and the tag-gated publish job was skipped. The portable-smoke
cleanup leak seen in run `47598829190` was fixed by closing the debug-port
process tree before deletion; the rerun has no cleanup warning. The earlier
`Build` run
[`47596885418`](https://github.com/kidseib/gnf-launcher/actions/runs/47596885418)
at `4d62c570` also completed success; its authenticated Windows log shows
`yarn build:win`, the wrapper invoking electron-builder without the release
flag, and a passing packaged launch assertion. This
table names verified source and evidence commits, not necessarily the live tip;
confirm `origin/development` before release work.

## GNF Launcher 1.0.1 — tester fixes, 2026-12-06

**Why.** The Beta.7 Windows pass reported four things testers could not use
through the portable app: Steam login worked but the library import failed, GOG
email verification ended on a white page, imported RecompLauncher games had no
artwork, and save backup was not findable in Extensions. The product version
moves to plain numeric `1.0.1` from here on.

**Steam.** Steam's owned-games API answers a private profile with an empty body,
which the orchestrator read as `steam-profile-private` and stopped. `readLibrary`
now falls back to `steam-local-library.ts`, which reads `config/loginusers.vdf`
for the signed-in SteamID64 and the `appmanifest_*.acf` records of every
`libraryfolders.vdf` entry. Games whose `StateFlags` are not "fully installed"
are skipped; each game keeps its existing playtime because the merge path only
fills the snapshot fields. The fallback is used only for a refused library: an
expired session, account mismatch, rate limit or outage keeps its own message,
and no failure deletes an imported game.

**GOG.** GOG redirects to `embed.gog.com/on_login_success`, which never shows the
code, so the browser step dead-ended. `startGogSignIn` now opens
`gog-auth-window.ts`, and `gog-auth-callback.ts` (pure, tested) decides whether a
navigation is GOG's return. The window closes, focus returns to GNF, and the
exchange runs in main; `notifyGogSignInFinished` tells the card. Production keeps
GOG's registered redirect; a fixture run uses the loopback callback. Codes and
tokens never cross an IPC boundary, and cancelling the window changes nothing.

**RecompLauncher.** Installed records and the public catalogue now join on the
stable catalogue id (`recomplauncher-<id>`). The join runs during an import and
again on detection through `enrichRecompLauncherGames`, which writes only empty
artwork fields and never touches launch paths, folders, favourites, playtime or
user artwork. A catalogue failure yields an empty index, so imports still work.

**Saves.** Extensions has one search (Browse and Installed) matching name,
description, id, permissions and capabilities, so "save", "backup" and "sync"
all find GNF Sync; the save panel names the owning manager. The published
`staging-beta7/gnf-sync-provider-1.0.0.gnfplugin` on extensions `main` was
downloaded and its SHA-256 matched the recorded `2d05eb3b…`.

**Version.** `package.json`, `branding.version.target` and
`publish.channel: latest` are plain `1.0.1`; `check-release-channel` passes and
`release-metadata.mjs` reports tag `v1.0.1`. Extensions gate on
`minHydraVersion 1.0.0-beta.7`, which `1.0.1` satisfies.

**Not verified:** live Steam and GOG accounts, an Electron GUI click-through of
the new sign-in window, the portable build of this commit, and two physical PCs
for save sync. Run the five checks in
[`1.0.1.md`](../release-notes/1.0.1.md) on the packaged portable before calling
any of it accepted.

**Candidate CI (1.0.1).** `Release (Windows)` workflow_dispatch run
[47612787361](https://github.com/kidseib/gnf-launcher/actions/runs/47612787361)
on `development` at `67bf72a6b5ca926a13d951c20ca26df09bd23b64` builds the
unsigned installer and portable EXE with the packaged runtime smokes. Its
tag-gated publish job is skipped for a branch ref, so the run produces
artifacts only. Download `GNF-Launcher-1.0.1-Windows-Portable.exe` from the run
and verify the SHA-256 printed by CI before handing it to a tester.

The full local suite at this commit: **3307 tests / 3275 pass / 9 fail /
22 skipped / 1 cancelled**. All nine failures are Windows-only environment
limits in code this session did not touch (`EPERM` on `fs.symlink` without
developer mode in the RPCS3, RetroArch, emulator-destination, restore-batch and
plugin-package suites, plus a 30 s timeout in `legendary-managed.test.mjs`).
The suites for this session's changes pass: Steam 180, GOG 41 + 9 callback,
recomplauncher 33, extension search 6, save-sync 22.

**Candidate CI, current run.** `Release (Windows)` run
[47613473111](https://github.com/kidseib/gnf-launcher/actions/runs/47613473111)
on `development` at `3f48ab17f911bde86a3cb2724db5ce1c57b12897`. The previous
dispatch, run `47612787361` at `67bf72a6b`, failed in _Verify custom seams_
because the seam still pinned `channel: "beta"`; that is fixed at `3f48ab17f`
(`check:seams` 22/22 locally). The portable it produces is
`gnf-launcher-1.0.1-portable.exe`, renamed to
`GNF-Launcher-1.0.1-Windows-Portable.exe` for the release asset.

### 1.0.1 shipped for Windows testing

**Download (direct, public):**
<https://github.com/kidseib/gnf-launcher/releases/download/v1.0.1/GNF-Launcher-1.0.1-Windows-Portable.exe>

Release `470945617`, title “GNF Launcher 1.0.1”, tag `v1.0.1` →
`3f48ab17f911bde86a3cb2724db5ce1c57b12897` (the sha CI built and tested), GitHub
prerelease checkbox on, not a draft.

| Asset                                   | Size          | SHA-256                                                            |
| --------------------------------------- | ------------- | ------------------------------------------------------------------ |
| GNF-Launcher-1.0.1-Windows-Portable.exe | 229,746,912 B | `3d4f7855475df641cca810227f36e21f702d255e0a1cb6fc94731a05bde51968` |
| gnf-launcher-1.0.1-setup.exe            | 257,148,766 B | `36b4faefaf05ae35e6ce663b46aa20b9f91cf468f6ad25a524e1195985bd6d8e` |
| gnf-launcher-1.0.1-setup.exe.blockmap   | 269,398 B     | —                                                                  |
| latest.yml                              | 353 B         | —                                                                  |

The portable EXE was downloaded back from the release and its SHA-256 matches
the built file byte for byte. `latest.yml` says `version: 1.0.1` and carries
the setup EXE's sha512, so numeric-channel updates resolve. `v1.0.0-beta.7`
(id `470885981`, 10 assets, `beta.yml`) was not modified: beta installs keep
the `beta` feed. `main` was not touched.

CI: [Release (Windows) run 47613473111](https://github.com/kidseib/gnf-launcher/actions/runs/47613473111)
— Windows x64 installer + portable, every step green: dependency install,
verify custom seams, typecheck, unit tests, package, and the portable
executable runtime smoke test. The tag-gated publish job was skipped because
the run was dispatched on a branch; assets were uploaded from the verified
artifact. The earlier dispatch `47612787361` failed only at _Verify custom
seams_ on the stale beta-channel marker, fixed at `3f48ab17f`.

**Not verified.** Nothing below was exercised on real accounts or hardware in
this session; it is unit and fixture coverage under `src/**/*.test.ts` plus the
packaged runtime smoke. No live Steam, GOG, RecompLauncher or extension-site
round trip was performed. The binary is unsigned, so Windows SmartScreen will
warn on first run.

**Five manual checks for the tester.**

1. Steam → Sync: your attached games appear, a second Sync adds no duplicates,
   and they are still listed after restarting the launcher.
2. GOG → Sign in: the in-app window finishes and returns focus to GNF with your
   owned games and artwork; cancelling it leaves the account untouched.
3. RecompLauncher: a previously imported game now shows its cover art, keeps
   its launch path, favourites and playtime, and can be found in global search.
4. Extensions: typing “save”, “backup” and “sync” each finds GNF Sync, and it
   installs disabled.
5. About shows 1.0.1 and Check for updates on a 1.0.0-beta.7 portable offers
   1.0.1.

**First unfinished task for the next session.**

Live end-to-end checks on real accounts from the published portable: the
Steam private-library fallback against an actually private profile, the GOG
in-app sign-in against production's registered redirect, and the RecompLauncher
enrichment against the live catalogue. Then the two-profile real-file save
exercise (backup, pull, conflict, restore, reinstall) and the two-PC check.
Deliberately left alone: `maxPackageVersion: "1.0.1"` in `src/main/branding.ts`
is the legacy publisher-key cutoff; and the nine local Windows-only failures
listed above need developer mode or a longer timeout to clear.

## GNF Launcher 1.0.2 — live feedback round, 2026-12-06

Testers reported four live failures from the published 1.0.1 portable: GOG
returned a grey page with `redirect_uri_mismatch`, Steam linked and then Sync
asked to sign in on every attempt, there was no save-sync settings page, and
imported games still had no art, metadata or update button.

| Ref                                       | Commit                                     | Meaning                                  |
| ----------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| `development` (1.0.2 source)              | `faf2da71fa03cba52d5ff5718c194ba03647cf22` | Version bump + notes, pushed             |
| `development` parent (Steam card copy)    | `ad613f4ea9de032b070e6638f86e3919d98e890d` | Reconnect path + translations            |
| `development` parent (saves + art)        | `97cb230a79e74830db0f541b1e46b8bfc1cec186` | Save sync page, art refresh, blurb       |
| `development` parent (GOG + version gate) | `f613cac21cb1949caa5332eecd791fc6050bb368` | `?origin=client`, relayed errors, bounds |
| Extensions `main` (GNF Sync indexed)      | `0fdd60b227988277db85554a9495df164e0e0c48` | Signed provider 1.0.0 in `index.json`    |

Commits in this round:

- `97cb230a7` — Settings → Save sync (`free-save-sync-settings` IPC, summary type
  moved to `src/shared/plugins/save-sync-settings.ts` so the renderer does not
  pull main-process modules). "Update art & metadata" on the RecompLauncher
  card and on each game page (`refresh-recomplauncher-metadata`), which fills
  missing cover/icon/logo for every RecompLauncher record and changes nothing
  on a second run. Catalogue blurb on the game page via
  `recomp-catalogue-description.ts`, and provider imports keep a description.
- `ad613f4ea` — the Steam card states that GNF has no Steam sign-in stored on
  the PC, offers Reconnect inside the message, and keeps Reconnect beside Sync
  after a sync that asked for one. en + pt-BR.
- `faf2da71f` — `package.json` and `branding.ts` `target` are `1.0.2`,
  `docs/release-notes/1.0.2.md`.

Verified locally: 76/76 recomplauncher + provider-contract + plugin-service,
186/186 steam-integration + settings-steam-state + integration-translations,
and the GOG / version-gate / plugin-service suites pass; `tsc -p
tsconfig.node.json` clean; `tsc -p tsconfig.web.json` clean apart from the
pre-existing `src/big-picture` errors. The whole-suite background run produced
no TAP lines locally (hung before the first file), so the full suite gate is
the CI run below.

**Candidate CI (1.0.2).** [`Release (Windows)` run
47620333000](https://github.com/kidseib/gnf-launcher/actions/runs/47620333000),
dispatched on `development`, head `faf2da71f`. Not yet finished when this
section was written.

**Not verified.** GOG's registered redirect is taken from Heroic/gogdl and the
GOG client, not from a live account in this build. The Steam reconnect copy
was not exercised against a live account. No live RecompLauncher catalogue
fetch was run here; the merge and blurb parsing are fixture tests.

### 1.0.2 shipped for Windows testing

**Direct download:**
<https://github.com/kidseib/gnf-launcher/releases/download/v1.0.2/GNF-Launcher-1.0.2-Windows-Portable.exe>

Release `470987112`, title “GNF Launcher 1.0.2”, tag `v1.0.2` →
`faf2da71fa03cba52d5ff5718c194ba03647cf22`, published as a **prerelease**
(not the latest release). `latest.yml` reports `version: 1.0.2`, so an
installed 1.0.1 offers this build.

| Asset                                   | Size (B)  | SHA-256                                                            |
| --------------------------------------- | --------- | ------------------------------------------------------------------ |
| GNF-Launcher-1.0.2-Windows-Portable.exe | 229760134 | `c2b3e2bef01ae7750663b526576155ca29a541f6318bfa4ceda7b7ff14b59351` |
| gnf-launcher-1.0.2-setup.exe            | 257119082 | `808296ab99a4c3e139f8c578daf44da416f2b20b763780803f4c9254a63c40b5` |
| gnf-launcher-1.0.2-setup.exe.blockmap   | 269599    | —                                                                  |
| latest.yml                              | 353       | —                                                                  |
| SHA256SUMS-release.txt                  | 382       | —                                                                  |

The portable was renamed from `gnf-launcher-1.0.2-portable.exe` to
`GNF-Launcher-1.0.2-Windows-Portable.exe` by copy, not rebuild. The asset was
downloaded back from the release and hashes to the built file's SHA-256 above,
byte for byte.

CI: [`Release (Windows)` run 47620333000](https://github.com/kidseib/gnf-launcher/actions/runs/47620333000)
on `faf2da71f` — every step success, including typecheck, **unit tests**,
build, the unpacked, portable-executable and installed runtime smoke tests, and
checksums.

**Five manual checks for the tester.**

1. GOG → sign in. The GOG window closes by itself, GNF comes to the front, and
   owned games show in Library and search with artwork. Cancel a second attempt
   and confirm nothing is left half-linked.
2. Steam → Reconnect (not Sync) and sign in in the window GNF opens; then Sync.
   Imported games appear, a second Sync adds no duplicates, and they survive a
   restart.
3. A previously imported RecompLauncher game → **Update art & metadata**. Cover
   and icon appear and the page explains the game; pressing it again changes
   nothing.
4. Settings → Save sync names the extension that owns save sync, its switches
   change that extension's settings, and Hydra Cloud still appears in a game's
   saves.
5. About shows 1.0.2.

**First unfinished task for the next session.**

Close the Steam loop for real if Reconnect still is not enough: the library
import needs Steam's own session, so a person who never signs in inside GNF's
Steam window can still fail. Options are a dedicated in-app Steam sign-in step
before Sync, or reading `appmanifest_*.acf` from the Steam install directory
without any session. Then: GOG sign-in against a live account, a live
RecompLauncher catalogue fetch, and the two-profile real-file save exercise
(backup, pull, conflict, restore, reinstall) with the physical two-PC check.

## GNF Launcher 1.0.3 — Steam reads its own sign-in, 2026-12-06

The tester's Steam loop came from the sync relying on a Steam web session GNF
had to capture itself, and from a Community-page check that failed the whole
run when it was missing. Being signed in to the Steam app counted for nothing.

| Ref                              | Commit                                     | Meaning                            |
| -------------------------------- | ------------------------------------------ | ---------------------------------- |
| `development` local Steam source | `40cb10078013977a01fff151af552bfe8cfd9f29` | local account + library source     |
| `development` status and retry   | `8ba4d7bbc0661e93ae62b1f2e919ff0d966dc02f` | three new failure messages + Retry |
| `development` per-game sync      | `6159da8bd717ad918d3c8d2d48bc83aaaf2ca7bb` | single game from local records     |
| `development` (1.0.3 source)     | `9d0890951dee6a6725332db19d41c6322cd7402e` | version bump + notes               |
| Extensions `main` (unchanged)    | `0fdd60b227988277db85554a9495df164e0e0c48` | GNF Sync 1.0.0 indexed             |

**What changed**

- `src/main/services/steam-integration/steam-local-source.ts` reads
  `loginusers.vdf` (account, `MostRecent`, `AllowAutoLogin`),
  `libraryfolders.vdf`, every `appmanifest_*.acf` (installed, queued and
  updating games) and `userdata/<id>/config/localconfig.vdf` (playtime).
- `resolveSteamSyncAccount` in `steam-sync-orchestrator.ts` prefers Steam's
  local account and treats GNF's own store session as optional; that store-page
  load was what produced "sign in again". A web session that exists is still
  used first for the library (full account, family sharing) and for
  achievements.
- The Community session no longer fails a sync; achievements are skipped when
  it is absent.
- New failures: `no-steam-installation`, `steam-signed-out`,
  `steam-library-empty`, alongside the existing private-profile case. The card
  keeps the last failure and shows a **Retry** that starts a real sync
  (en + pt-BR).
- Per-game sync (`collectGameSyncPayload`) uses the same resolution.

**Verification (fixtures, not a live account).**
`steam-local-source.test.ts` builds a simulated Steam tree — two library
folders, installed/queued/updating manifests, a `localconfig.vdf` with
playtime, and `loginusers.vdf` variants — and asserts: the SteamID64 resolves
without any GNF session, all library folders are used, playtime converts to
seconds, each of no-installation/nobody-signed-in/empty-library arrives as its
own outcome, a different account is flagged, and two reads produce identical
libraries with no repeated appid. `steam-local-library`, orchestrator-adjacent,
settings-steam-state and integration-translation suites all pass
(steam-integration: 191 passing, 1 pre-existing skip, 0 failures). Node
typecheck clean; web typecheck clean apart from the pre-existing
`src/big-picture` errors.

**Candidate CI (1.0.3).**
[`Release (Windows)` run 47624139933](https://github.com/kidseib/gnf-launcher/actions/runs/47624139933),
head `9d0890951dee6a6725332db19d41c6322cd7402e`.

**Not yet done.** Publish `v1.0.3` as a prerelease with
`GNF-Launcher-1.0.3-Windows-Portable.exe`, then download it back and compare
its SHA-256 with the built artifact. Not live-tested against a real Steam
account: the local path is proven on a simulated tree only. The save-sync
two-profile real-file exercise and the live GOG/Recomp account checks are left
for the next pass.

### 1.0.3 shipped for Windows testing

**Direct download:**
<https://github.com/kidseib/gnf-launcher/releases/download/v1.0.3/GNF-Launcher-1.0.3-Windows-Portable.exe>

Release `471010578`, title “GNF Launcher 1.0.3”, tag `v1.0.3` →
`9d0890951dee6a6725332db19d41c6322cd7402e`, **prerelease only**. The 1.0.2
release (`470987112`) is untouched and still a prerelease. `latest.yml` inside
the build reports `version: 1.0.3`; About and the updater read the same number.

| Asset                                   | Size (B)  | SHA-256                                                            |
| --------------------------------------- | --------- | ------------------------------------------------------------------ |
| GNF-Launcher-1.0.3-Windows-Portable.exe | 229771629 | `6eb6f2cffac12545aa926f3da58d0945ee40084bec19faa945fbcc18271f8472` |
| gnf-launcher-1.0.3-setup.exe            | 257148508 | `f73795986521ae7a248c7ff7ee707157a90a95977bb30f3cb5ff757b1f09de56` |
| gnf-launcher-1.0.3-setup.exe.blockmap   | 269351    | `decd6fa0e36802e6914822d4237e61e3011fa4546954f4d0086fd0a23bc529c2` |
| latest.yml                              | 353       | `67094e451bac1e2f4dfcde3b0292042bf6b5470fe2451bda717e8cfab31a491a` |
| SHA256SUMS-release.txt                  | 382       | —                                                                  |

The portable was copied to the release asset name (not rebuilt). It was
downloaded back from the release and hashes to the built artifact's SHA-256
above, byte for byte. CI:
[`Release (Windows)` run 47624139933](https://github.com/kidseib/gnf-launcher/actions/runs/47624139933)
on `9d0890951` — every step success: typecheck, **unit tests**, build, the
unpacked, portable-executable and installed runtime smoke tests, checksums.

**Five manual checks for the tester.**

1. Signed in to the Steam app, press Sync (no Reconnect). The sync finishes and
   your installed Steam games appear in Library and search.
2. Press Sync again: no duplicates, nothing removed.
3. Restart the launcher: the imported games are still there.
4. Quit and sign out of Steam, then Sync. You should see “GNF found Steam, but
   nobody is signed in” with Retry, and your games must stay in Library. Sign
   back in, press Retry, and the sync should succeed.
5. About shows 1.0.3.

**First unfinished task for the next session.**

Live confirmation of the local path on a real Steam install: the simulated tree
proves parsing and outcomes, but nobody has yet run Sync against a real
`loginusers.vdf`/`localconfig.vdf` from the published portable. Also worth
adding: imported-from-local games may want their Steam artwork, which today
comes from the web path. Then the deferred items: save-sync two-profile
real-file exercise (backup, pull, conflict, restore, reinstall) and the live
GOG/Recomp account checks.

## GNF Launcher 1.0.4 — bug sweep, 2026-12-06

A full sweep of Steam sync, Recomp discovery/art and save sync after the tester
reported that 1.0.3 still failed to import a Steam library.

| Ref                            | Commit                                     | Meaning                                          |
| ------------------------------ | ------------------------------------------ | ------------------------------------------------ |
| `development` sweep            | `e9db334eb6b1edd997f9c555e32dd4c41b397828` | local Steam source, Recomp merge, settings write |
| `development` non-destructive  | `99298eff72d26416248b4caaa1b4f907e2358a44` | local snapshot keeps uninstalled imports         |
| `development` path portability | `153dc9c937e02f7eb6c2d8f7ae12020738e1be4f` | Windows library paths on any host                |

**What the sweep fixed**

- Steam: a local-only sync no longer publishes an installed-only snapshot on
  its own; GNF's already-imported Steam games are sent with it, so the merge
  cannot hide uninstalled titles. An empty owned-games answer and a rejected
  session both fall back to Steam's files. Current clients are read through
  `AutoLogin`/`timestamp` and lower-case keys, and one-line `loginusers.vdf`
  files parse.
- Steam: achievement scraping is best-effort. A 401, a rate limit or a page
  error skips the rest of the achievements instead of discarding the library.
  Successful local syncs say so and keep **Reconnect** visible.
- Recomp: one fill-what-is-empty merge owns cover, icon, logo, description,
  developers and tags for import, discovery and the refresh action; the game
  page no longer downloads the catalogue per view; write failures are counted
  and shown.
- Save sync: a text setting is written on pause/blur/leave, not per keystroke,
  because every write restarts the plugin host.

**Verification.** Targeted suites: steam-integration + recomplauncher +
provider contract + library-sync + save-sync 379 tests (378 pass, 1 pre-existing
skip). Both typechecks clean (web apart from the pre-existing `src/big-picture`
errors), ESLint clean on touched files. Fork CI:
[run 47634372301](https://github.com/kidseib/gnf-launcher/actions/runs/47634372301)
on `e031eec42ce25a73e066af9e5645abdc707abbdd` — **success** (typecheck, unit
tests, seams, GNF Sync two-profile real-file end-to-end).

**Known limit to repeat to testers.** A first sync with no GNF Steam session
imports installed, queued and updating games only. Connecting Steam inside GNF
is what brings the rest of the owned library and achievements. A library that
1.0.3 already hid is restored only by that full sync, not by a local read.

**Not verified.** The client publishes the stored imports with a local snapshot;
whether the server echoes them back unchanged before the hide step runs is a
server-side assumption (a full web sync is the safe recovery). A local snapshot
also omits achievements, and the server's meaning for an absent field is unknown.

### 1.0.4 shipped for Windows testing

**Direct download:**
<https://github.com/kidseib/gnf-launcher/releases/download/v1.0.4/GNF-Launcher-1.0.4-Windows-Portable.exe>

Release `471074686`, title “GNF Launcher 1.0.4”, tag `v1.0.4` →
`e031eec42ce25a73e066af9e5645abdc707abbdd`, **prerelease only**, not the latest
release. The 1.0.2 and 1.0.3 releases are untouched. `latest.yml` in the
artifacts reports `version: 1.0.4`; About and the updater read the same number.

| Asset                                   | Size (B)  | SHA-256                                                            |
| --------------------------------------- | --------- | ------------------------------------------------------------------ |
| GNF-Launcher-1.0.4-Windows-Portable.exe | 229780597 | `0aa2feae0e4a59c2322c1de19553ea98da35dc3d04a9e54694a6dd8399c44ab6` |
| gnf-launcher-1.0.4-setup.exe            | 257170292 | `5a5432b6a2631574924e56153ff8170aaf4434d0f549dc8db6c92371436b0191` |
| gnf-launcher-1.0.4-setup.exe.blockmap   | 269346    | `d101942e1d594cf06282d688d9999a92f8d28e0af0a09f52a901b6e0a67cde6f` |
| latest.yml                              | 353       | `cd1e9762afbc274f682e4c79e0e15807a5bee6d3785e573ca6c7699528d9dcb4` |
| SHA256SUMS-release.txt                  | 382       | —                                                                  |

Build: [`Release (Windows)` run 47634374370](https://github.com/kidseib/gnf-launcher/actions/runs/47634374370)
on `e031eec42` — success, including the unpacked, portable-executable and
installed runtime smoke tests. The portable was copied to the release asset name
(not rebuilt), uploaded, then downloaded back from the release; the downloaded
file is 229,780,597 bytes and hashes to `0aa2feae…` above, byte for byte.
GitHub's own asset digest matches. Local packaging was not used: this machine has
no Rust toolchain (`spawn cargo ENOENT`), so the workflow built it.

**Five manual checks for the tester.**

1. Steam: with games already in Library, press Sync twice. The second finishes
   with no duplicates and nothing hidden, including uninstalled titles.
2. Steam: press Reconnect, sign in, then Sync. The full owned library should
   import and the completion message should stop saying the library came from
   this PC.
3. Recomp: **Update art & metadata** on an imported game fills a missing cover
   and description and keeps a cover chosen earlier.
4. Save sync: change a text setting, wait, leave and return; the value is saved
   once and the plugin is not restarted per keystroke.
5. About shows 1.0.4.

**First unfinished task after 1.0.4.** Live test on a real Windows Steam
install: confirm a local-only sync keeps uninstalled imports, then sign in to
Steam inside GNF and confirm the full library replaces it. After that, the
save-sync two-profile real-file exercise and the live GOG/Recomp checks.

## GNF Launcher 1.0.5 — GOG sign-in fix, 2026-12-07

1.0.5 is a Windows test prerelease built from `development`. It carries the
GOG in-app sign-in fix and the review fixes found before publication. It is
not a stable release and does not replace the latest stable line.

| Ref                             | Commit                                     | Meaning                                                                |
| ------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| `development` release candidate | `4553d87b9b8668523447ae7f5ffa42bc919c45e0` | window ownership, import-failure notice and review fixes               |
| `development` review fixes      | `65abc7145ed433eaf3af2a6c5e02c9d248456d81` | remove production loopback listener, close-during-exchange, cover fill |
| `development` version + notes   | `bb61b8331e187d5142fce85bd901c076f407babd` | `package.json` 1.0.5, `docs/release-notes/1.0.5.md`                    |
| GOG sign-in fix                 | `31bf85208`                                | in-app window, state, retry, import, redaction                         |
| real-window e2e                 | `ce3a01878`                                | hidden Electron scenarios (`aa56a4771` is its tree)                    |
| published 1.0.4                 | `e031eec42ce25a73e066af9e5645abdc707abbdd` | left untouched                                                         |

The release and tag target is `4553d87b9b8668523447ae7f5ffa42bc919c45e0`.
This handoff is a later docs/test-cleanup commit on `development`; verify the
current tip with `git rev-parse origin/development`. The tag itself contains the
packaged code described here.

**What changed since 1.0.4**

- GOG sign-in runs in a GNF-controlled window and catches GOG's return before
  `embed.gog.com/on_login_success` can render its code-less white page. Server
  redirects, page-script navigations, pre-load returns and social popups are
  all inspected. A rejected or expired code leaves a GNF explanation page with
  a retry; closing before a code is a cancellation; closing while the exchange
  is in flight lets that exchange finish and reports its real outcome.
- The production window no longer starts a loopback HTTP callback listener.
  GOG's registered HTTPS return is the only production path, so a local process
  cannot POST a code into a listening port. The fixture/dev parser remains.
- A newer sign-in attempt owns the window and the card. A late result from a
  replaced attempt cannot close or report over the newer window. The hidden
  Electron test covers that two-attempt race.
- A successful link runs the GOG provider import and emits the library refresh
  event, so owned games and their cover/actions appear in the existing Library
  and search. A failed post-link import is reported on the card as “could not
  add your GOG games automatically; use Sync to retry”, not only logged.
- The provider import and its refresh event are covered by the fixture and
  contract tests; the rendered Library/search card on screen was not clicked
  in this environment. Manual check 4 covers that surface.
- Re-syncing a provider fills a missing `libraryHeroImageUrl` from the
  catalogue cover but never replaces a hero the user already has.

**GOG verification — what is proven and what is not**

Proven locally on this candidate:

- `gog-auth-callback`, `gog-auth-roundtrip` and provider-contract suites:
  **43/43 pass**. The round trip covers the captured return, code exchange,
  encrypted session save, fixture account read, owned games with cover/icon,
  restart, and an already-used code retried with GOG's reason.
- The real hidden-Electron harness drives the production window through a 302
  return, a JavaScript return, a return before the page finishes loading, a
  popup, a code-less success, a stale state, a cancellation before a code, a
  rejected code, closing during the exchange, and a second attempt replacing a
  still-exchanging first. **All checks pass**; the source is
  `scripts/gog-auth-window.e2e.cjs`.
- Redaction lives in `redactGogSecrets` (`gog-auth-callback.ts`): query and
  fragment secrets are replaced before an error enters `GogError`, an IPC
  message or a log; the window and provider-import logs call it too. The
  session is stored through the existing encrypted OS credential store.

**Not proven live.** No real GOG account or credential is available to this
environment. The actual GOG authorization server, the email/authenticator
presentation, the live token exchange, the live owned-library response, the
artwork URLs and the installer download were not exercised. The fixture and
hidden window prove GNF's handling, not GOG's current live responses. The one
remaining manual step is the first item under manual checks.

**CI and build**

| Run                  | SHA         | Result                                                         | URL                                                                           |
| -------------------- | ----------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Fork CI              | `4553d87b9` | success                                                        | <https://github.com/kidseib/gnf-launcher/actions/runs/47913129349>            |
| Release (Windows)    | `4553d87b9` | success                                                        | <https://github.com/kidseib/gnf-launcher/actions/runs/47913143713>            |
| Build                | `4553d87b9` | success (attempt 2; re-ran the cancelled Linux production job) | <https://github.com/kidseib/gnf-launcher/actions/runs/47913129291/attempts/2> |
| Text Integrity       | `4553d87b9` | success                                                        | <https://github.com/kidseib/gnf-launcher/actions/runs/47913129227>            |
| Fork CI (GOG commit) | `ce3a01878` | success                                                        | <https://github.com/kidseib/gnf-launcher/actions/runs/47638632837>            |

The Release job builds and smoke-tests the unpacked app, the actual portable
wrapper and a silently installed copy. Local packaging is not used on this
machine because it has no Rust toolchain (`spawn cargo ENOENT`).

### 1.0.5 shipped for Windows testing

**Status:** published 2026-12-07 as prerelease `472881214`; it is not the latest
release. Tag `v1.0.5` -> `4553d87b9b8668523447ae7f5ffa42bc919c45e0`.

**Direct download:**
<https://github.com/kidseib/gnf-launcher/releases/download/v1.0.5/GNF-Launcher-1.0.5-Windows-Portable.exe>

Release page: <https://github.com/kidseib/gnf-launcher/releases/tag/v1.0.5>

| Asset                                   | Size (B)  | SHA-256                                                            |
| --------------------------------------- | --------- | ------------------------------------------------------------------ |
| GNF-Launcher-1.0.5-Windows-Portable.exe | 229777388 | `5bac4638358a62abaa3013a7b3504c80097aa87d69624cee847a27e523a1c2bb` |
| gnf-launcher-1.0.5-setup.exe            | 257166882 | `466e65fcfb8d5350c6666e2a4b7926a777260f68b97736f6b5d5c980d8c60fd6` |
| gnf-launcher-1.0.5-setup.exe.blockmap   | 269661    | `9ce8ca1a2dc1de1fcf67dc7d2f7519d9437e0f77dff05c87f3129573c11ded89` |
| latest.yml                              | 353       | `2aa29979d2afe1b20200d1e2e97b2533c4b1ccf15b385796dcad60f141108964` |
| SHA256SUMS-windows.txt                  | 378       | `89b6ab14c2ef5ed169130627477ed45642d09c02afeb6f28fb2dc30724090e7c` |
| SHA256SUMS-release.txt                  | 382       | `1292457d6e7c6424e8bf0deeb18ecb85736f7b7c26a7f879280792f0d0987fe2` |

The portable was copied from the workflow artifact to the release asset name
(not rebuilt), uploaded, then downloaded back through the public release URL.
The downloaded file is exactly 229,777,388 bytes and hashes to `5bac4638…`
above; `cmp` against the uploaded copy exits 0 and GitHub's asset digest matches.
`latest.yml` reports `version: 1.0.5`; About and the updater read the same
number. The v1.0.4 release (`471074686`, tag `e031eec42`, portable
`0aa2feae…`) was not modified. No stable “latest” release exists because every
1.0.x release, including this one, is checked as a prerelease.

**Manual checks for the tester (five).**

1. **Live GOG link (the one unproven step):** connect a real account. After
   the email/authenticator step, GNF must return to the front connected and not
   on a white page. Then confirm the owned games appear with covers and the
   Install/Play/Update actions, and restart once.
2. Close the GOG window before finishing: the card says cancelled, stays
   disconnected and keeps the games already in Library.
3. Reject or reuse a GOG code: GNF shows the reason with a retry, not a blank
   window; no code or token appears in the message.
4. A GOG game in Library and search has its cover and the supported action;
   importing it once keeps the artwork after a restart.
5. About shows 1.0.5. The portable does not self-update; an installed build on
   plain 1.0.5 does not opt into prereleases, so this test prerelease is not
   offered as a stable update.

## Steam sync on upstream's Store-session model — 2026-12-08

**Status:** landed on `development` and pushed. `development` is level with
`upstream/main` again after a second clean merge, so the watch reports “up to
date” — but read the permission note below before trusting a future watch run.
No version bump, tag or release was made at the time (the product version was
`1.0.5`).

| Commit      | Role                                        | Fork CI                                                                                 | Upstream watch                                                                                                             |
| ----------- | ------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `392b16ffd` | port onto `SteamStoreSession`               | [47966616768](https://github.com/kidseib/gnf-launcher/actions/runs/47966616768) success | —                                                                                                                          |
| `309eb1dad` | `--no-ff` merge of `1582ab849`              | [47966931357](https://github.com/kidseib/gnf-launcher/actions/runs/47966931357) success | [47968794288](https://github.com/kidseib/gnf-launcher/actions/runs/47968794288) success                                    |
| `f9ef8ac04` | docs (HANDOFF, UPSTREAM_SYNC)               | [47969109190](https://github.com/kidseib/gnf-launcher/actions/runs/47969109190) success | [47969120184](https://github.com/kidseib/gnf-launcher/actions/runs/47969120184) success                                    |
| `495056ea0` | orchestrator Store-session test             | [47971841916](https://github.com/kidseib/gnf-launcher/actions/runs/47971841916) success | —                                                                                                                          |
| `f1b65baf0` | docs (this section + run ids)               | [47973495583](https://github.com/kidseib/gnf-launcher/actions/runs/47973495583) success | —                                                                                                                          |
| `dc1437987` | 401 meaning on both sync paths              | [47975398216](https://github.com/kidseib/gnf-launcher/actions/runs/47975398216) success | —                                                                                                                          |
| `fec7ce8db` | docs: correct the test record               | [48012276546](https://github.com/kidseib/gnf-launcher/actions/runs/48012276546) success | [48012286079](https://github.com/kidseib/gnf-launcher/actions/runs/48012286079) **failed** — see below                     |
| `476c47fef` | `--no-ff` merge of `d8eece5d0`              | — (first pushed inside `08cc7ecfe`)                                                     | —                                                                                                                          |
| `08cc7ecfe` | Community dedupe, 429 test, watch tolerance | [48014205194](https://github.com/kidseib/gnf-launcher/actions/runs/48014205194) success | — (drift zero ran on `2c8b2ed09`: [48015350544](https://github.com/kidseib/gnf-launcher/actions/runs/48015350544) success) |
| `1b7a94ddd` | conditional watch tolerance                 | [48017212614](https://github.com/kidseib/gnf-launcher/actions/runs/48017212614) success | [48017212706](https://github.com/kidseib/gnf-launcher/actions/runs/48017212706) success (drift zero)                       |
| `6851992c5` | refusal precedence + its test               | [48019279365](https://github.com/kidseib/gnf-launcher/actions/runs/48019279365) success | — (the docs head after this one is covered by the per-branch lists)                                                        |

`development` contains `upstream/main` twice over: `1582ab849` from the first
merge (`309eb1dad`), then `d8eece5d0` from a second `--no-ff` merge
(`476c47fef` — three souvenir-retry commits, no conflicts, and nothing under
`src/main/services/steam-integration/` touched). Both merge branches stay on
the remote as records of the resolutions; nothing was force-pushed and no tag
was touched.

**The watch went red once, and the sync was not the reason.** Run
[48012286079](https://github.com/kidseib/gnf-launcher/actions/runs/48012286079)
on `fec7ce8db` saw those three new upstream commits, merged them cleanly,
pushed `sync/upstream-20261208-d8eece5d0` (`05691791e`) — and then failed in
`gh pr create` with “Resource not accessible by integration
(createPullRequest)”. The cause is one switch of the repository's _Settings →
Actions → General → Workflow permissions_: **Allow GitHub Actions to create and
approve pull requests** is off (`can_approve_pull_request_reviews: false` in
`/actions/permissions/workflow`). The workflow's own `permissions:` block
allows the push; that switch alone decides whether the same token may open the
pull request. Earlier green watches were drift-zero runs, so this path had
never opened one. `08cc7ecfe` names that exact refusal as the one it tolerates
— a warning with the compare link in the job summary, because the merge and the
push already succeeded — and still fails on any other `gh pr create` error with
its real message. A real conflict fails the job as before. Turning that switch on restores the pull request; until then, open it by
hand from the compare link the warning prints. This is the one item here that
needs a human with repository settings rather than a Steam account.

The table stops at the last commit whose own run was opened and checked. The
commit that records this section is itself covered by the per-branch lists:
[Fork CI](https://github.com/kidseib/gnf-launcher/actions/workflows/fork-ci.yml?query=branch%3Adevelopment)
and
[Upstream watch](https://github.com/kidseib/gnf-launcher/actions/workflows/upstream-watch.yml?query=branch%3Adevelopment),
newest first.

**What the port changed.** Upstream replaced the store `webapi_token` with
`SteamStoreSession`: the hidden Store page reads only `data-userinfo`, then
answers protobuf calls through an in-page `fetch`, so the session exists only
while that page is open. GNF's 1.0.4/1.0.5 path resolved a token up front and
read Steam's own files when it could not.

- `steam-web-api.ts`, `steam-store-session-config.ts` and
  `steam-store-session.ts` are upstream's files now. GNF keeps one addition:
  `hasSteamStoreSessionCookie()`, the pre-flight that stops a sync opening a
  hidden Store window for someone who never signed in inside GNF.
- `steam-sync-source.ts` (new) is the single decision point. It resolves the
  linked account into `{ local, store }`, runs the whole web phase inside one
  Store session, and degrades to Steam's files only for a session that is
  missing, expired, belongs to another account, is refused as private, or
  answers with an empty library. A rate limit, a broken payload or any other
  failure still fails the sync, so a stored library is never replaced by this
  PC's installed subset.
- `steam-sync-orchestrator.ts` reads library and achievements inside one
  session (the window cannot be reopened later), keeps the local read plus
  `mergeLocalSteamLibraryWithStored` as the degraded path, and keeps
  1.0.4/1.0.5 behaviour: achievements never discard a downloaded library, and a
  per-game sync falls back to Steam's local playtime. When Steam's files cannot
  answer either, the refusal that names the account problem survives: “make
  your profile public”, not this PC's “nothing installed” or “nothing local”.
  “Steam is signed out” still wins, because that one is about this PC.
- From upstream's side of that file the merge takes two newer fixes: a Family
  read that fails fails the sync instead of publishing a library without the
  shared games, and a 403 is a private profile rather than a session problem
  (only 401 means “sign in again”). The 401/403 split has a test here; the
  Family refusal does not — the fixtures hold no Family data, and upstream's
  own suite is what covers it. That trade is deliberate: publishing a library
  that silently omits the shared games is worse than a sync that has to be
  retried, which is why the upstream behaviour was kept rather than softened.

**Tests.** Fork CI on `6851992c5`: **3,420 tests, 3,398 pass, 0 fail, 22
skipped**; seams 22/22, both typechecks, format clean, and the Save Sync
real-file job is 70/70. The Steam directory alone is 222 tests (221 pass, 1
skipped, 0 fail); `yarn test:sync` is 70/70. `steam-sync-source.test.ts` (21
tests) drives both paths with fixtures: a working Store session read end to end
through the real protobuf `GetOwnedGames` request, and the fallback for a
signed-out local Steam, an expired session, a 401 (both on the library path and
on the per-game path), a private profile, an empty library, a broken
owned-games fetch (must fail, not fall back), a 429 on the same request (a rate
limit is not an empty library either), a missing Steam install (the refusal
wins), cancellation, per-game playtime from local files, and a private
profile paired with a local library that answers empty (the refusal the user
can act on must win over “nothing local”). Each of those mutation-checks:
adding 429 or 500 to the fallback set, removing the 401/account/private
clauses, or narrowing the refusal precedence back to “not installed” turns a
named test red.
`steam-sync-orchestrator.test.ts` (5 tests) loads the real orchestrator with
the app services stubbed and Steam's own modules real, which pins what the
helper cannot: one hidden session for the whole web phase, a 401 becoming the
local union, a 401 with nothing installed becoming `steam-session-required` (so
the UI offers Reconnect instead of printing an HTTP code), `gamesImported`
counted before the union, a signed-out failure publishing nothing, and no
hidden window when GNF holds no sign-in. The Community read in that fixture is
signed out, so achievements are skipped there; their session reuse is code, not
a test. `steam-web-api.test.ts` is upstream's protobuf coverage and
`steam-store-session.test.ts` is upstream's.

**Rate limits are not one rule.** A 429 on the owned-games request fails the
sync: Steam is saying “later”, which is not “nothing owned”, and publishing
this PC's installs would look like every uninstalled game was removed. A 429
during the achievement scrape only stops that scrape — the library that already
downloaded is published without achievements, which is upstream's behaviour and
also 1.0.4/1.0.5's. `SteamRateLimitedError` is back in
`steam-sync-errors.ts` exactly as upstream defines it even though neither path
throws it today: the file is a superset of upstream's again, so upstream's next
edit to it will not conflict, at no behavioural cost. The library and the
per-game read also share one `readCommunitySession`, so “logged out” and
“another account” cannot drift apart between them.

**Not proven live.** No Windows portable was built and no real Steam account
was synced here: the tests use fixtures, so the live `steamLoginSecure`
cookie, the hidden Store page and Steam's current protobuf answers were not
exercised. On this Windows host the Steam directory, both typechecks, ESLint
and Prettier run and pass; the full `yarn test` is not usable here (it has died
with the child-process initialisation error `3221225794`, and a later review
attempt hung for 18 minutes without TAP output), so CI is the all-suite gate.

**First unfinished task for the next session.** One live Windows sync on the
portable with a real linked account — the Store-session path has never run
against Steam itself: confirm owned games import with artwork, Library and
search visibility, a second sync with no duplicates, and persistence after a
restart. Then the live GOG round trip from the 1.0.5 section (GOG's current
email/authenticator page) and the save-sync two-profile real-file exercise.

## 1.0.10 — owner follow-up — 2026-12-09

Four owner requests, one tester prerelease.

- **GOG first attempt.** Root cause is a token rotation race, not a timed
  request: `getGogAccountStatus`, the library read and the provider import can
  all call `readSession` while the stored token is expired. GOG rotates the
  refresh token on every exchange, so two parallel refreshes left the loser
  holding a token that had just been replaced; GOG rejected it and a later
  manual retry succeeded. `readSession` now shares one in-flight refresh
  (`gog-manager.ts`). A transient owned-games failure (`gog/offline`,
  `gog/rate-limited`, `gog/bad-response`) is retried three times with 400 ms and
  1,200 ms waits, then the existing single sentence is shown. Not reproduced
  against a live GOG account in this session.
- **Custom integration metadata.** The provider protocol already allowed more
  than the host kept: `browseProvider` projected only objectId, title, cover,
  icon, description, developers, tags and installed. `PluginProviderGame` and
  `ProviderGame` now carry `publishers`, `releaseDate` and `screenshots`;
  validation drops bad URLs individually; `mergeProviderGame` and
  `createProviderLibraryGame` persist them; the game page shows the date and
  publisher line and a screenshot gallery when the fields exist. The Recomp
  catalogue parser reads `released`, `publisher` and `screenshots`, and the
  existing "Update art & metadata" action fills them.
- **Source table.** `src/shared/source-websites.ts` is the only source-name to
  website mapping. Settings → Download Sources resolves the name there; the
  feed host fallback is gone, so a Hydra or plugin page can never be opened as
  a source site, and an unknown source stays text. "Get download sources"
  remains unchanged.
- **RecompLauncher read path.** Confirmed on the owner's machine:
  `%APPDATA%\com.recomplauncher.app\library.json`. `recomplauncher-library.ts`
  also accepts `RECOMPLAUNCHER_LIBRARY_PATH` (a `library.json` file or its data
  folder) and Linux Tauri/Flatpak locations. Installed entries are imported as
  `custom` games with the RecompLauncher executable, enriched from
  `https://recomplauncher.com/pc-catalog-web.json`, and launched through
  RecompLauncher. The RecompLauncher integration card title opens
  `https://recomplauncher.com`.

## 1.0.11 — provider metadata completion — 2026-12-09

Audit of 1.0.10 found that `validateProviderGames` accepted `developers` and
`tags`, but `createProviderLibraryGame` and `mergeProviderGame` never wrote
them. Only RecompLauncher kept a developer, through its separate catalogue
merge; every other custom integration lost both lists.

- Both fields are now persisted on create and update, and the provider test
  asserts them.
- The description cap is 100,000 characters (was 2,000); screenshots keep up to
  200 HTTPS URLs of at most 2,048 characters each, and one bad URL is skipped.
- Settings → Download Sources makes the source name the link. The RecompLauncher
  card resolves its site once from `source-websites.ts`; no fallback URL.
- `fetchGogLibrary` refreshes once and retries when GOG rejects a clock-valid
  access token with 401. A transient refresh failure keeps the credentials.
- 1.0.10 was published before this fix; its Windows assets stay immutable.
  1.0.11 is the build testers should install.
