<div align="center">

![GNF Launcher — Your games. Finally found.](./brand/gnf-banner.svg)

# GNF Launcher

**Your games. Finally found.**

GNF Launcher (GamesNotFound) is an independent, upstream-compatible gaming
launcher built on [Hydra](https://github.com/hydralauncher/hydra). It keeps
Hydra's library, catalogue, downloads, torrents, achievements, accounts, themes,
Big Picture and official Hydra Cloud, and adds a plugin-first layer for
integrations.

[![Build](https://github.com/kidseib/gnf-launcher/actions/workflows/build.yml/badge.svg)](https://github.com/kidseib/gnf-launcher/actions)
[![Fork CI](https://github.com/kidseib/gnf-launcher/actions/workflows/fork-ci.yml/badge.svg)](https://github.com/kidseib/gnf-launcher/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-7B2CFF.svg)](./LICENSE)

**Current prerelease:** `1.0.0-beta.6` · **Beta.7 candidate:**
`1.0.0-beta.7` in validation · **Upstream base:** Hydra `4.4.2` ·
**Plugin SDK:** 2/3/4 · **Active branch:** `development`

[Download the current prerelease](https://github.com/kidseib/gnf-launcher/releases/tag/v1.0.0-beta.6) ·
[Beta.7 candidate notes](./docs/release-notes/1.0.0-beta.7.md) ·
[Candidate manifest](./docs/development/BETA7_CANDIDATE.md) ·
[Local agent start](./START_HERE.md) ·
[Agent handoff](./docs/development/HANDOFF.md)

</div>

## Current status

| Area                                                                          | Status                     | Evidence / limit                                                              |
| ----------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------- |
| GNF identity, Midnight tokens, branded titlebar/navigation                    | **Working**                | Renderer QA and typecheck/build; see [roadmap](./docs/development/ROADMAP.md) |
| Home, Library, Catalogue, Downloads, Settings, Sources and Save Sync surfaces | **Working in renderer QA** | Packaged Windows runtime/M3 checks passed; no human click-through             |
| Native downloads, torrent queue and completed downloads                       | **Working**                | Unit/build checks; packaged smoke tests ran in CI                             |
| Signed plugin index, package verification and plugin host                     | **Working**                | Official key ring and signed-package tests; live third-party repo unverified  |
| Provider installation jobs and owned-provider actions                         | **Partial**                | Fixture-tested GOG/Recomp flows; live accounts remain unverified              |
| GOG interactive sign-in, native install/update                                | **Partial**                | Fixture-tested sign-in/install/update; live account not verified              |
| Optional personal Save Sync plugin / two-PC recovery                          | **Partial / unverified**   | Signed GNF Sync 1.0.0 staged; one shared-folder run passed; no two-PC run     |
| Big Picture, Game Details outside Save Sync, full theme parity                | **Partial**                | Upstream surfaces preserved; not all were redesigned or manually reviewed     |

This table is the short version. The authoritative status is
[`docs/development/ROADMAP.md`](./docs/development/ROADMAP.md); releases and
rollback points are in
[`docs/development/CHECKPOINTS.md`](./docs/development/CHECKPOINTS.md).

## Screenshots

![GNF Home](./docs/screenshots/gnf-home.png)
![GNF Library](./docs/screenshots/gnf-library.png)
![GNF Catalogue](./docs/screenshots/gnf-catalogue.png)
![GNF Downloads](./docs/screenshots/gnf-downloads-active.png)

More evidence: [Extensions Browse](./docs/screenshots/gnf-extensions-browse.png),
[Save Sync](./docs/screenshots/gnf-save-sync.png),
[custom hero](./docs/screenshots/gnf-home-custom-hero.png),
[Ember theme](./docs/screenshots/gnf-home-ember-theme.png),
[1180 px layout](./docs/screenshots/gnf-home-1180.png) and the
[full screenshot directory](./docs/screenshots). These are Chromium renderer
captures with a mocked Electron IPC boundary, not packaged GUI captures.

## What GNF is

- **An independent launcher.** It has its own update feed, install identity and
  profile handling. An official Hydra build is never offered as an update, and GNF
  is never offered to official Hydra users. The Windows install identity
  `gg.hydra.moreintegrations` is kept so existing installs upgrade in place.
- **Upstream-compatible.** The core remains Hydra under the MIT licence.
  Custom download sources, in-app downloads, the torrent engine, achievements,
  accounts, themes, Big Picture and Hydra Cloud are preserved.
- **Plugin-first.** Providers and integrations can be installed, updated,
  disabled, rolled back and removed without rebuilding the launcher.
- **Made to keep your data.** Existing Hydra and pre-GNF fork profiles are
  adopted in place — never copied, never silently downgraded.

## GNF Extensions

The signed plugin repository lives at
[`kidseib/gnf-extensions`](https://github.com/kidseib/gnf-extensions):

```text
https://raw.githubusercontent.com/kidseib/gnf-extensions/main/index.json
```

The launcher trusts the GNF Extensions publisher ring and verifies every
download against both the repository SHA-256 and an Ed25519 package signature.
Packages use the `.gnfplugin` extension; legacy `.hydraplugin` archives remain
installable. The default index ships the current itch.io, RecompLauncher and GOG
providers, so a fresh profile does not need a manual repository URL.

GNF Sync 1.0.0 and RecompLauncher 1.0.3 were signed by the official 2026 key
and are staged as installable updates in
[`index-beta.7.json`](https://raw.githubusercontent.com/kidseib/gnf-extensions/main/index-beta.7.json).
The signed GOG 0.2.0 archive is retained in
[`staging-beta7`](https://github.com/kidseib/gnf-extensions/tree/main/staging-beta7)
but is not indexed because the launcher bundles newer GOG 0.3.0. The staged
updates are deliberately **not active in `index.json`** until a Beta.7 launcher
is approved; the existing signed packages stay available for rollback.

Open **Settings → Extensions** to browse the catalogue, review permissions,
install a package, change its settings, disable it or roll back an update.
Installing or updating a plugin never rebuilds or restarts GNF. The plugin SDK,
host boundary and signing contract are documented in
[`docs/PLUGINS.md`](./docs/PLUGINS.md).

## Store and library features

### Library

- Add games you own, or any executable as a custom game, and organise them with
  collections, favourites and pins
- Import Steam, Epic and itch.io libraries, playtime and achievements
- Scan drives for games that are already installed
- Track playtime for everything launched through GNF
- Customise covers, heroes, logos and icons, or pick artwork from SteamGridDB
- Create desktop and Steam shortcuts for any game

### Catalogue and downloads

- A catalogue with suggestions, reviews and ProtonDB ratings on Linux
- Built-in download manager with queue, pause/resume, seeding control and
  automatic extraction
- Custom download sources and debrid support
- Torrents through libtorrent

### Classics and emulation

- Point GNF at your ROM folders for a matched library with covers and metadata
- DuckStation, PCSX2, RPCS3, shadPS4, PPSSPP, Dolphin and RetroArch support
- Recomps and per-game Proton/UMU settings on Linux

### Achievements, social and cloud

- Steam and Epic achievements merged per game, plus RetroAchievements and
  emulator trophy tracking
- In-game achievement notifications with a custom unlock sound
- Official Hydra Cloud saves, achievements, souvenirs and profile features
- Friends, chat, screenshots and leaderboards
- Save Sync with a folder you control; the signed GNF Sync provider is staged
  for Beta.7 and no two-PC recovery is claimed

### Everything else

- Big Picture mode for controller-first play
- Custom themes and the theme store
- 30+ languages
- Windows and Linux builds; portable builds keep their data beside the launcher

## Downloads

The current prerelease has Windows x64 installer and portable builds, and Linux
x64 AppImage, deb and RPM packages. The Beta.7 candidate is **not published**;
its artifacts are release-candidate test builds and require owner approval:

- [Windows installer](https://github.com/kidseib/gnf-launcher/releases/download/v1.0.0-beta.6/gnf-launcher-1.0.0-beta.6-setup.exe)
- [Windows portable](https://github.com/kidseib/gnf-launcher/releases/download/v1.0.0-beta.6/gnf-launcher-1.0.0-beta.6-portable.exe)
- [Linux AppImage](https://github.com/kidseib/gnf-launcher/releases/download/v1.0.0-beta.6/gnf-launcher-1.0.0-beta.6.AppImage)
- [Linux deb](https://github.com/kidseib/gnf-launcher/releases/download/v1.0.0-beta.6/gnf-launcher_1.0.0-beta.6_amd64.deb)
- [Linux RPM](https://github.com/kidseib/gnf-launcher/releases/download/v1.0.0-beta.6/gnf-launcher-1.0.0-beta.6.x86_64.rpm)
- [All release assets](https://github.com/kidseib/gnf-launcher/releases/tag/v1.0.0-beta.6)

`SHA256SUMS-windows.txt` and `SHA256SUMS-linux.txt` cover the binary assets;
`beta.yml` and `beta-linux.yml` are the updater feeds. Windows builds are
**unsigned**. Verify the checksum before running an installer downloaded from
anywhere else. The old `hydra-more-integrations` URLs redirect here. Beta.7
candidate checksums, test instructions and the five grouped acceptance checks
are in [`docs/release-notes/1.0.0-beta.7.md`](./docs/release-notes/1.0.0-beta.7.md).

## Brand

| Token           | Value     |
| --------------- | --------- |
| Electric purple | `#7B2CFF` |
| Sapphire blue   | `#0B6BFF` |
| Neon pink       | `#FF2D9B` |
| Midnight        | `#0B0D2A` |
| Ice white       | `#E9F2FF` |

The primary lockup, wordmark, app icon, installer sidebar and social banner are
in [`brand/`](./brand) as original SVGs. `npm run brand:render` turns the icon
and sidebar into the PNG/ICO/ICNS/BMP files the app and installer need, so a
fresh checkout does not depend on committed binaries. See
[`brand/README.md`](./brand/README.md).

## Updates and migration

The first GNF beta intentionally jumped from the legacy `4.4.2-mi.N` line to
`1.0.0-beta.1`. The updater understands both lines and treats GNF as the
successor; it allows the one-time epoch jump but still refuses foreign builds
(including official Hydra), downgrades and installs on portable builds.

- The Windows install identity is kept so the installer upgrades the existing
  directory in place.
- A fresh GNF profile lives in `GNFLauncher`. Existing
  `HydraMoreIntegrations`, `hydralauncher` and `Hydra` profiles are adopted in
  place on first start. Close official Hydra before opening GNF: a profile is a
  single-writer LevelDB database and two launchers must not use it at once.
- Portable builds keep `Hydra-Portable-Data` if it exists and use
  `GNF-Portable-Data` for new installs.
- `GNF_PROFILE_DIR` / `GNF_PROFILE_MODE=separate` replace `MI_PROFILE_DIR` /
  `MI_PROFILE_MODE`; the old names still work.

The repository is now `kidseib/gnf-launcher`; `kidseib/hydra-more-integrations`
redirects to it. Do not install an official Hydra package over GNF, or GNF over
official Hydra. See [`docs/FORK.md`](./docs/FORK.md) for the full update,
portable-profile and legacy-bridge contract.

## Build from source

Requirements are the same as upstream Hydra:

- Node.js and Yarn
- Rust toolchain (for `hydra-native`)
- Git and a C++ toolchain (Visual Studio C++ Build Tools on Windows, GCC/Clang
  on Linux; CMake and CTest come through vcpkg)

```bash
yarn install --frozen-lockfile
yarn typecheck
yarn build
yarn test
yarn build:win:portable   # Windows portable
yarn build:linux          # AppImage, deb, rpm
```

`postinstall` builds the Rust native addon. On Windows x64 and Linux x64 the
libtorrent bridge comes from prebuilt binaries; other platforms build it from
source. `yarn check:seams` verifies the fork-specific registration points.

## Verification status

- `yarn typecheck` (node + web): exit 0.
- `yarn build`: exit 0; `out/main`, `out/preload` and `out/renderer` produced.
- Full unit suite at the visual milestone: **3142 tests / 3126 pass / 0 fail /
  16 skipped**.
- Beta.6 Windows and Linux workflows completed through typecheck, the unit suite,
  packaging, smoke tests, checksum verification and publication. All ten assets
  were downloaded; both SHA-256 manifests pass and match GitHub's digests.
- `yarn check:seams`, targeted ESLint, Prettier and `git diff --check` pass on
  the validated source.

The visual QA harness runs the real renderer components against a mocked
Electron IPC boundary. It is **not** an Electron GUI run: packaged GUI
click-through, live store sign-in, live GOG/RecompLauncher accounts and live
third-party repository installs were not performed here. Windows builds are
unsigned.

## Development documents

Read [`AGENTS.md`](./AGENTS.md) for permanent rules. Start current work at
[`docs/development/HANDOFF.md`](./docs/development/HANDOFF.md), then the
[roadmap](./docs/development/ROADMAP.md), the
[checkpoint ledger](./docs/development/CHECKPOINTS.md) and the approved
[visual roadmap](./docs/design/GNF_VISUAL_ROADMAP.md). Archived planning files
are under [`docs/archive/`](./docs/archive).

## Attribution

GNF Launcher is a fork of [Hydra](https://github.com/hydralauncher/hydra) by
Los Broxas, used under the MIT licence (see [`LICENSE`](./LICENSE)). Hydra's
name, upstream code and official services remain the property of their
respective owners. The GNF name, wordmark, icon and palette are original to this
fork. The wordmark outlines were generated from
[Russo One](https://fonts.google.com/specimen/Russo+One) (SIL Open Font
License 1.1); no font binary is redistributed.
