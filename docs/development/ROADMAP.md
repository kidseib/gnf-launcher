# GNF Launcher roadmap

**Status date:** 2026-12-13
**Current release:** `v1.0.13` for Windows x64 and Linux x64
**Active branch:** `development`
**Stable promotion branch:** `main`

**1.0.13 (2026-12-12):** maintenance release. It carries the download-page
fix and the achievements repair carried over from 1.0.12.

This is the single authoritative status page. The historical direction lives in
[`DIRECTION.md`](./DIRECTION.md), the release ledger in
[`CHECKPOINTS.md`](./CHECKPOINTS.md), and the approved visual direction in
[`../design/GNF_VISUAL_ROADMAP.md`](../design/GNF_VISUAL_ROADMAP.md).

Status meanings:

- **Working** — implemented and covered by unit/type/build checks and, where
  stated, Chromium renderer QA. It does not imply a packaged GUI run.
- **Partial** — implemented in source with a known missing runtime, account,
  provider or packaged-app check.
- **Planned** — approved direction, not implemented or not ready to use.
- **Unverified** — no evidence yet. Do not describe it as working.

## Latest release priorities

- Partial: Recomp imported metadata and search, GOG authentication and library,
  unified store/source selector, source host/directory links, installed
  tester update feed and portable release notices. See [HANDOFF.md](./HANDOFF.md) for test evidence and remaining
  live flows.
- Partial: renderer memory. Screens are fetched on demand since 2026-12-13, so
  the start screen parses 5.5 MB of JavaScript instead of 9.8 MB. The process
  memory of an installed build is not measured; see
  [IDLE_MEMORY_2026-12-13.md](./IDLE_MEMORY_2026-12-13.md).
- Planned: safe, verified automatic portable executable replacement with
  rollback; wider provider catalogue discovery and install support.

## Working

- GNF identity, Midnight/Purple/Blue/Pink/Ice tokens, branded titlebar and
  navigation, and theme-aware active states.
- Home, Library, Catalogue, Downloads, Extensions, Integrations, Sources,
  Settings and Save Sync surfaces in the renderer, with loading, empty and error
  states. Only Home and the shell load at start: every other screen, and every
  Big Picture screen, is fetched when its route first opens (2026-12-13).
- Native download manager, torrent queue, pause/resume/cancel controls and
  completed-download handling.
- Bulk download-source import/export, deduplication and validation.
- Signed plugin index/package verification, publisher-key pinning and the plugin
  host/capability boundary.
- Beta.7 official publisher key ring: new packages use the active key,
  existing packages keep verifying under legacy/retired keys, official key
  migration is forward-only, a bounded legacy overlap keeps already-published
  packages installable, repository entries can bind to a signature key,
  rollback rebinds the restored package and explicit revocation survives
  restarts. The artifact-only workflow signs only with the active key, runs
  from `development` behind a branch-restricted environment, and fails closed
  without the secret or public key. The original key is retained as
  `legacy`; `gg.gamesnotfound.extensions.2026` is the active key and has signed
  GNF Sync 1.0.0, RecompLauncher 1.0.3 and GOG 0.2.0.
- Provider installation-job UI and host contract: stable job identity, progress,
  pause/resume/cancel, interruption recovery and destination selection.
- Release packaging and checksum verification for the current beta; the Windows
  and Linux workflows completed through packaging, smoke tests and publication.
- Folder-backed Save Sync UI and local snapshot logic, covered by tests and
  renderer QA.
- Beta.7 manifest-driven provider Integrations: every installed provider uses
  the shared card; the hardcoded itch.io and RecompLauncher panels are gone;
  the signed itch package reads its key through the shared vault and the Recomp
  source reads its data folder from the manifest.
- Beta.7 Save Sync manager choice: an opt-in per-game pre-launch pull restores a
  newer snapshot after taking a safety snapshot, but skips when local save files
  changed since the last snapshot so the user can review it manually. Enabling
  GNF Sync pauses every Hydra Cloud automatic path (legacy and v2) for that game
  while its folder is configured and available, including Recompilation; if the
  folder disappears, Hydra automatic sync resumes as the safe fallback. Steam/
  Epic client-side sync still needs the user's own attention and is called out
  in the UI. Safety snapshots are tagged and never offered as a remote state.
- Beta.7 integration-card responsiveness: heading/actions reflow at the container
  breakpoint, the Settings rail becomes a horizontal scroller at 900 px and
  below, and renderer QA checks 800, 1024, 1440 and 2560 px without card or action
  overflow.
- Beta.7 bundled Hydra Services control plane: official accounts, profiles,
  achievements, social, subscriptions and Cloud are gated by one persisted
  preference. Disabling closes SSE, friends and chat and stops official API
  calls; Hydra Cloud automatic save sync falls back to the local path.

## Partial

- Beta.7 Save Sync extraction: the folder-backed engine, UI, pre-launch pull
  and automatic-sync exclusion work, and `gg.gamesnotfound.sync` now exists as
  an SDK 4 save-provider source in `gnf-extensions` with a real signed-package
  lifecycle test. Post-exit hooks are claimed once per game session across the
  process, emulator and Recompilation watchers, the close claim stays
  single-flight while a backup runs, and only GNF Sync can activate the
  save-provider config. Safety snapshots survive pruning and remote selection.
  The folder engine still lives in the launcher. GNF Sync 1.0.0 is signed by
  the official 2026 key and staged in `index-beta.7.json`; it is **not active**
  in the default index. A packaged two-profile recovery run on one shared
  folder passes, including fresh-machine pull, cross-machine restore, conflict
  refusal and uninstall preservation. Public-key registration, the Actions
  secret and three signing runs are complete.
- Provider ownership: disabling/uninstalling a plugin stops its provider actions
  in the tested paths, but the real GUI click-through and live provider flows
  still need a packaged desktop run.
- GOG provider: the published signed 0.1.0 package browses the owned catalogue
  and imports it. The Beta.7 launcher bundles GOG 0.3.0 with installed-copy
  detection and a launch action. The officially signed 0.2.0 archive is retained
  in `staging-beta7/` for provenance but deliberately not indexed, because it
  would be a downgrade. The account/install/update plumbing is fixture-tested; a
  live GOG account, refresh and native real-account enumeration remain
  unverified.
- RecompLauncher: the published signed 1.0.1 package imports installed
  recompilations, but it predates the declarative data-folder setting,
  catalogue and provider jobs. Catalogue browse, provider launch, `libraryPath`,
  and install/update jobs are in the officially signed 1.0.3 artifact, staged in
  `index-beta.7.json` but not active. The host keeps native auto-detection as a
  fallback for the signed 1.0.1 package. A live release install was not
  exercised.
- Signed itch.io 1.0.1: its manifest has no credential field, so the host
  exposes the existing `itch-api-key` vault entry through the shared provider
  card using the declared `integration:itch` capability. A future signed
  package should declare the credential itself.
- Save Sync: folder-backed snapshots and restore review exist, and the packaged
  two-profile recovery run passed on one shared folder. A real two-PC
  Syncthing/cloud-client run remains unverified. The official publisher
  signature is now produced; index publication and installation on a packaged
  key-ring build remain pending.
- Theme compatibility: Hydra selectors and tokens are preserved and the main
  settings/hero accent colours now follow GNF tokens, but some GNF surfaces
  still contain explicit neutral colours. Do not claim complete theme parity.
- Localisation: many new GNF strings are translated, but not every new settings
  string is covered in every locale.
- Big Picture and Game Details retain upstream behaviour. Only the Save Sync
  section of Game Details was restyled; the rest of that page and onboarding are
  not part of the Beta.6 visual pass.

## Planned

- Beta.7 external candidate is built from `development` at `095409251`; the
  product version is `1.0.0-beta.7`, but no Beta.7 tag or release exists. The
  candidate includes the 2026 publisher ring, the staged signed providers, the
  portable-test cleanup fix and a verified local Windows build path. The five
  manual acceptance checks and owner publication approval remain the release
  gate.
- GOG account/session flow, native download/install/update and a provider job
  adapter with real-account validation.
- RecompLauncher catalogue discovery, installation and update support when a
  supported interface exists.
- Optional personal Save Sync transport (for example WebDAV, SMB or a Syncthing
  folder index) on top of the existing folder-backed engine.
- Remaining GNF visual surfaces, full theme parity, accessibility review and
  complete localisation.
- Additional providers only after a documented interface and acceptance plan
  exist. Planned providers are not current features.

## Unverified

- Packaged Electron GUI click-through on a real Windows or Linux desktop.
- Process memory of an installed build. The start-screen renderer payload is
  measured; the RSS of every process is not.
- Live store accounts, live Hydra Cloud, live GOG, live RecompLauncher and real
  third-party repository installations.
- A complete two-PC Save Sync recovery and a disabled-plugin mid-job recovery.
- Actual provider downloads/installs with a real provider account.
- Anything described in older documents as "done" without current evidence.

## Release and branch policy

- `main` holds the validated promotion line; `development` is the only active
  development branch.
- The historical Beta.4 and Beta.5 tags have no release objects. The current
  Windows test release is 1.0.6; use plain numeric product versions going forward.
  Verify CI and acceptance before publishing 1.0.7.
- Do not bump the version, add a new integration or redesign a surface during a
  maintenance task. Beta.7 starts only from an explicit development request.
- Every status claim must link to evidence in the checkpoint ledger or be labelled
  unverified.
