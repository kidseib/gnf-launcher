# GNF Launcher — approved visual product roadmap

**Read this document before UI, provider, download-manager, or save-sync development.** This is the owner's approved direction for GamesNotFound (GNF), not a claim that the depicted features are implemented.

## Visual reference bundle

The owner approved ten original concept renders: nine application views and one development roadmap. The compressed archive is named `GNF_Visual_Roadmap_Under4MB.zip` (SHA-256 `3b8a2ed68682f9ccfab5d34138bd421dd70325523735da42c516a41b9a65713d`).

**Archive upload pending:** place the archive in `docs/design/` beside this file, or extract the images there. Until it is present, use the written design specification below. Do not claim the archive is already in Git or substitute unrelated images.

Expected files:

1. `01_Home.jpg` — dashboard: cinematic hero, featured games, recently played, compact persistent download queue, source and extension status.
2. `02_Login_and_Onboarding.jpg` — optional sign-in, continue locally, connect stores, guided setup.
3. `03_Catalogue_Mid_Scroll.jpg` — browsable multi-provider grid, sticky filters, genre/source/ownership/install status, grid/list options.
4. `04_Unified_Library.jpg` — owned and installed games, source filters, selected-game inspector, play/update/verify/sync actions as supported.
5. `05_Extensions_Marketplace.jpg` — discovery, installed, updates, categories, search, provider cards, permissions, compatibility and real install/update actions.
6. `06_Integrations.jpg` — native versus plugin-powered providers, connected/disabled states, refresh/manage controls. Uninstalled plugins disappear; available ones belong in Extensions.
7. `07_Download_Sources.jpg` — existing sources plus bulk TXT/multiline import, validation, deduplication, retry and export.
8. `08_Downloads_and_Install_Manager.jpg` — common queue across original Hydra and supported plugin jobs, actual progress/speed/ETA, cancel/pause/resume where supported, storage and destination management.
9. `09_GNF_Sync.jpg` — optional personal save-sync plugin, guided two-PC setup, storage provider choice, snapshots, pre-launch pull, post-exit backup, conflicts and recovery.
10. `10_Development_Roadmap_Concept.jpg` — illustrative product roadmap; dates and completeness labels in the image are inaccurate placeholders. Use actual repository checkpoints instead.

## Design system

- GNF Launcher / GamesNotFound. Tagline: Your games. Finally found.
- Midnight navy #0B0D2A, electric purple #7B2CFF, sapphire blue #0B6BFF, neon pink #FF2D9B, ice white #E9F2FF.
- Distinctive futuristic wordmark and application icon, subtle 404/glitch motifs, glass-like dark surfaces, restrained luminous gradients, clear hierarchy, game artwork and consistent controls.
- Persistent navigation: Home, Library, Catalogue, Downloads, Extensions, Integrations, Sources, Sync (when plugin installed), Settings. Preserve access to all original Hydra features, including Big Picture, social and achievements.
- Use reusable tokens/components, responsive layouts, keyboard accessibility and reduced motion. Do not replace or break upstream theme store/editor, CSS selectors, variables, imports or custom themes. Keep upstream licensing and attribution.
- Concept art, games, counts, ratings, provider names, URLs, download progress and account states are illustrative. Do not implement fake features or copy mock data into production. No mandatory GNF account or hosted service.

## Product direction and development gates

GNF is one application to discover, download, install, update and launch games from supported sources, not merely a shortcut importer.

- Retain native upstream Steam, Epic, Classics, official Hydra Cloud and original download-source compatibility, including bulk TXT import/export.
- Keep fork-specific providers independently installable, signed and updateable through gnf-extensions. Disabled plugins stay visible but inactive; uninstalled plugins disappear without deleting user games or saves. Avoid native fallback for removed fork-specific plugins.
- Prioritize GOG owned library and genuine native installation using gogdl/Heroic references; then Amazon Games / Prime Gaming using Nile (not Luna). Respect account ownership, DRM, licenses and declared capabilities. Delegate unavoidable external-client operations honestly.
- Extend the SDK for catalogues and real installation jobs; unify search, library, download manager and game details without discarding provider ownership or user metadata.
- Expand RecompLauncher from installed imports to project discovery, official installation/update and configuration of user-owned required game files; reuse upstream Classics where possible.
- GNF Sync must be an optional independent plugin using existing Ludusavi/Rclone/save-sync code and personal or shared storage. Start with one reliable two-PC workflow, keep both versions on conflict, never silently overwrite saves, retain paid Hydra Cloud separately.
- Complete approved GNF UI progressively; prioritize stability and functionality over superficial recoloring.

## Checkpoint — December 3, 2026 (Pacific time)

- Origin: Hydra More Integrations, mi.19 recovery, Beta 1 release and legacy updater bridge.
- Beta 1 manually confirmed upgrade, library/settings retention, downloads, custom sources and extension discovery/install. Official Hydra Cloud remains manually untested.
- Beta 2 not officially published. Freebuff `gnf/1.0.0-beta.2` checkpoint `46df542bc`; Codex `codex/gnf-store-sdk` checkpoint `87aa6eb93`; extensions `codex-gnf-store-sdk` checkpoint `26815409`. These are historical reference points, not instructions to reset a newer branch.
- Codex staged itch.io/RecompLauncher packages and GOG owned-catalogue foundations. SDK 3, branding/icon fixes and Compatibility responsiveness work exist on the Codex branch. Official signing, live GOG login/installation and manual freeze verification remain open. Freebuff bulk source work and ownership fixes must be preserved when reconciling branches.
- GNF Sync plugin, unified install jobs, full visual refresh and complete theme parity remain development targets. Stable 1.0 has no committed date.
- Always fetch current branches and read `docs/development/HANDOFF.md`, `docs/development/ROADMAP.md`, `docs/development/CHECKPOINTS.md` and current release evidence before acting. Reconcile divergent agent work; do not repeat completed tasks or force-push. The dated checkpoint notes below are historical evidence, not current implementation status.

Agents should use these references for design decisions and include screenshots of real implemented UI at milestone handoff. Verify actual runtime behavior and clearly label fixture tests, unimplemented features and signing blockers.
