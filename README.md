<div align="center">

![GNF Launcher — Your games. Finally found.](./brand/gnf-banner.svg)

# GNF Launcher

**Your games. Finally found.**

GNF Launcher (GamesNotFound) is an independent, upstream-compatible gaming
launcher built on [Hydra](https://github.com/hydralauncher/hydra). It keeps
Hydra's library, catalogue, downloads, torrents, achievements, accounts, themes
and official Hydra Cloud, and adds a plugin-first layer for integrations.
Plugin-based personal save sync is planned rather than shipped in this beta.

[![Build](https://github.com/kidseib/hydra-more-integrations/actions/workflows/build.yml/badge.svg)](https://github.com/kidseib/hydra-more-integrations/actions)
[![Fork CI](https://github.com/kidseib/hydra-more-integrations/actions/workflows/fork-ci.yml/badge.svg)](https://github.com/kidseib/hydra-more-integrations/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-7B2CFF.svg)](./LICENSE)

**Beta:** `1.0.0-beta.1` · **Upstream base:** Hydra `4.4.2` · **Plugin SDK:** 2

</div>

## What GNF is

- **An independent launcher.** It has its own update feed, install identity and
  profile handling. An official Hydra build is never offered as an update, and
  GNF is never offered to official Hydra users.
- **Upstream-compatible.** The core remains Hydra under the MIT license. Custom
  download sources, in-app downloads, the torrent engine, achievements,
  accounts, themes, Big Picture and Hydra Cloud are preserved.
- **Plugin-first.** Providers and integrations can be installed, updated,
  disabled, rolled back and removed without rebuilding the launcher. See
  [GNF Extensions](#gnf-extensions).
- **Made to keep your data.** Existing Hydra and pre-GNF fork profiles are
  adopted in place — never copied, never silently downgraded.

## GNF Extensions

GNF Extensions is the preconfigured, signed plugin repository for GNF Launcher,
served from free GitHub static hosting:

```text
https://raw.githubusercontent.com/kidseib/gnf-extensions/main/index.json
```

The launcher trusts the GNF Extensions publisher key and verifies every
download against both the repository SHA-256 and an Ed25519 package signature.
Packages use the `.gnfplugin` extension; legacy `.hydraplugin` archives remain
installable.

Open **Settings → Plugins** to browse the catalogue, review permissions, install
a package, change its settings, disable it or roll back an update. Installing or
updating a plugin never rebuilds or restarts GNF.

The plugin SDK (version 2) is documented in [`docs/PLUGINS.md`](./docs/PLUGINS.md)
and the working example lives in
[`examples/plugins/catalogue-provider`](./examples/plugins/catalogue-provider).

## Store and library features

### Library

- Add games you own, or any executable as a custom game, and organize them with
  collections, favorites and pins
- Import Steam, Epic and itch.io libraries, playtime and achievements
- Scan drives for games that are already installed
- Track playtime for everything launched through GNF
- Customize covers, heroes, logos and icons, or pick artwork from SteamGridDB
- Create desktop and Steam shortcuts for any game

### Catalogue and downloads

- A rich catalogue with suggestions, reviews and ProtonDB ratings on Linux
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
- Save Sync with a folder you control (plugin-based personal sync is planned, not part of this beta)

### Everything else

- Big Picture mode for controller-first play
- Custom themes and a theme store
- 30+ languages
- Windows and Linux builds; portable builds keep their data beside the launcher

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
[`brand/README.md`](./brand/README.md) for usage and regeneration.

## Updates and migration

The first branded beta intentionally jumps from the legacy `4.4.2-mi.N` line to
`1.0.0-beta.1`. The updater understands both lines and treats GNF as the
successor; it allows the one-time epoch jump but still refuses foreign builds
(including official Hydra), downgrades, and installs on portable builds.

- The Windows install identity (`gg.hydra.moreintegrations`) is kept so the
  installer upgrades the existing directory in place instead of creating a
  second install.
- A fresh GNF profile lives in `GNFLauncher`. Existing `HydraMoreIntegrations`,
  `hydralauncher` and `Hydra` profiles are adopted in place on first start.
  Close official Hydra before opening GNF: the adopted profile is a single-writer
  LevelDB database and two launchers must not use it at the same time.
- Portable builds keep `Hydra-Portable-Data` if it exists and use
  `GNF-Portable-Data` for new installs.
- `GNF_PROFILE_DIR` / `GNF_PROFILE_MODE=separate` replace `MI_PROFILE_DIR` /
  `MI_PROFILE_MODE`; the old names still work.

The GitHub repository name is unchanged for now. Do not install an official
Hydra package over GNF, or GNF over official Hydra.

## Build from source

Requirements are the same as upstream Hydra:

- Node.js and Yarn
- Rust toolchain (for `hydra-native`)
- Git and a C++ toolchain (Visual Studio C++ Build Tools on Windows, GCC/Clang
  on Linux; CMake and CTest come through vcpkg)

```bash
yarn install
yarn build:win:portable   # Windows portable preview
yarn build:linux          # AppImage, deb, rpm
yarn typecheck
yarn test
```

`postinstall` builds the Rust native addon. On Windows x64 and Linux x64 the
libtorrent bridge comes from prebuilt binaries; other platforms build it from
source.

## Verification status

This branch is the `1.0.0-beta.1` source beta. Branding, version ordering, the
legacy-to-GNF update bridge and profile adoption are covered by unit tests;
packaged installers still need a Windows and Linux manual test pass. Nothing in
this README should be read as a console/installer test result.

## Attribution

GNF Launcher is a fork of [Hydra](https://github.com/hydralauncher/hydra) by
Los Broxas, used under the MIT license (see [`LICENSE`](./LICENSE)). Hydra's
name, upstream code and official services remain the property of their
respective owners. The GNF name, wordmark, icon and palette are original to this
fork. The wordmark outlines were generated from
[Russo One](https://fonts.google.com/specimen/Russo+One) (SIL Open Font
License 1.1); no font binary is redistributed.
