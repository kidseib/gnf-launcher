# GNF development direction

> **Historical record.** This page preserves product direction and milestone
> decisions. It is not a live status owner. Do not add current status here;
> update [`ROADMAP.md`](./ROADMAP.md) instead. Release evidence is in
> [`CHECKPOINTS.md`](./CHECKPOINTS.md), and branch state is in
> [`HANDOFF.md`](./HANDOFF.md). "Done" below means done at that milestone, not
> every part verified in a packaged app.

## Vision

GNF (GamesNotFound) is an independent, extensible gaming launcher built on
Hydra's foundation. It combines Hydra's downloading capabilities, Playnite's
extensibility and a distinctive premium gaming interface.

Non-negotiables: custom sources, integrated downloads, torrents, achievements,
accounts, themes, official Hydra Cloud and upstream compatibility stay. No
mandatory subscription and no new hardcoded custom integrations. GNF Sync stays an
optional future plugin built on Ludusavi/Rclone/Syncthing. No Neo rewrite.

## Decision log

### 2026-12-07 — Save Sync is a first-class built-in feature

This decision supersedes the earlier “GNF Sync stays an optional future
plugin” clause in the vision while preserving every other non-negotiable.

- Free personal Save Sync is a built-in GNF feature, surfaced as **Settings →
  Save sync** directly beside **Extensions**, not buried in one game's
  settings. Its master switch, selected folder and per-game switches live on
  that page; a game's **Options → Save sync** tab is a shortcut to the same
  records. The signed `gg.gamesnotfound.sync` extension remains optional and
  uses the same state.
- Save Sync continues to use a user-controlled folder (provider desktop client
  or mounted share). GNF stores no provider credentials and calls no provider
  API. It still uses Ludusavi and the existing `hydra:<shop>:<object id>`
  bindings.
- The rule for the same game on two PCs is newest non-safety snapshot wins by
  default; a restore is always an explicit action (except an opt-in pre-launch
  pull with no local changes), and a PC never deletes the other PC's
  snapshots.
- A release can omit the feature with the build-time `GNF_SAVE_SYNC=0` switch,
  which removes its Settings entry, game panel, IPC handlers and automatic
  hooks without deleting user data. The shipping default is present.
- Rclone/Syncthing integration remains an optional extension direction rather
  than a requirement for the built-in folder workflow. No Neo rewrite.

## Release lines

| Line            | Version        | Channel     | Purpose                          |
| --------------- | -------------- | ----------- | -------------------------------- |
| GNF beta        | `1.0.0-beta.6` | `beta`      | current prerelease product line  |
| Legacy bridge   | `4.4.2-mi.N`   | `mi-stable` | keeps `4.4.2-mi.*` users updated |
| Stable (future) | `1.0.0`        | `latest`    | after the beta line              |

The bridge is published from its own branch and frozen once legacy users can
update; it is not the branch new product work lands on. The beta line keeps the
GNF identity: `appId` `gg.hydra.moreintegrations`, `GNF Launcher`,
`GNFLauncher` profile with in-place adoption.

## M1 — true plugin architecture

Goal: itch.io and RecompLauncher become genuinely independent signed plugins
distributed through `gnf-extensions`, Integrations reflects installed and enabled
plugins beside the upstream integrations, and disabling or uninstalling a provider
plugin stops its actions, background work and integration UI without deleting
user data.

Done:

- Plugin host, manifest/SDK v2, Ed25519 signing, publisher pinning, trusted
  repositories, rollback, crash-loop safe mode, credential vault, capability
  broker (`docs/PLUGINS.md`).
- The itch provider ships as a real package (`resources/plugins/itch-provider`)
  with provider actions, opt-in background refresh and `integration:itch`
  library access; the native itch path remains the fallback.
- Settings → Integrations now reads the installed plugin list through one
  renderer hook: a store whose only owner is a disabled plugin renders a
  disabled card with a link to Plugins instead of the native controls, plugin
  providers without a native card are listed under _Plugin providers_, and
  uninstalling the plugin hands the store back to the upstream integration
  (`getShopIntegrationOwnership`).
- Launch/install honours the same ownership from the registry only: `openGame`
  (every store) and the game-details Play/Install buttons report
  `plugin/provider-disabled` while the owning plugin is disabled instead of
  silently taking the native path, and the itch installer event refuses the
  same fallback. The hero shows a plain “enable it under Settings → Plugins”
  message, not the Epic launch error.

Gaps recorded at this milestone:

- The published signed RecompLauncher package (1.0.1) imports installed
  recompilations only. Catalogue browse and provider launch exist in the staged
  1.0.2 source but are not signed or published; installation and update remain
  unavailable until a supported interface exists. This remains a host-side
  migration project, not a native fallback to re-add.
- The itch provider is published in `gnf-extensions` as signed 1.0.1 and is also
  bundled with the app; the external signed gate is satisfied.
- Fully plugin-owned HTML panels, native modules and arbitrary plugin timers are
  still outside the host contract.

## M2 — a distinct GNF experience

Goal: a recognisable design system rather than a Hydra recolor — navigation,
layouts, cards, typography, controls, dialogs, notifications and loading
states. Plugins becomes a polished marketplace, Integrations modular.

Done:

- Brand system and generated app icon/installer assets (`brand/README.md`);
  `GNF Launcher` product identity and update epoch.
- In-app lockup (`GnfBrand`) in the Settings rail and the Plugins marketplace
  header.
- The itch and RecompLauncher settings cards and the integrations doc now say
  GNF instead of Hydra in user-facing copy.

Not done:

- A full typography/layout system; the rest of the app still uses Hydra's shell
  and primitives. This is the largest open design gap and needs a display server
  to review visually.
- About 150 renderer strings still say Hydra; official service names (Hydra
  Cloud, upstream Hydra) must stay. This is tracked in the archived beta
  backlog (`T-084`); the current roadmap owns its status.

## M3 — download source experience

Goal: bulk import of source URLs from TXT files, multiline paste and TXT export,
with blanks/comments ignored, deduplication, per-line validation and results,
retry for failures, bounded concurrency, existing sources preserved and
downloads responsive.

Done: Settings → Download sources → _Import list_ parses pasted text or a TXT
file offline, reports every line (ready, duplicate, already present, invalid),
imports three at a time through the existing registration service, keeps a
per-line result list, retries failures (replacing the row, not appending it),
hides a skipped line once it has a result so a source that was just added does
not reappear as “already present”, and exports the current list as TXT that the
importer reads back.

## Historical test feedback

This table records feedback from the earlier beta test. It is not a current
status page; see `ROADMAP.md` for what is working today.

| Area                                                                                                                   | Status                                                                       |
| ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| upgrade, library, settings, catalog, downloads, sources, plugin install, repository discovery, itch.io, RecompLauncher | works (reported by the product test, not re-run in this workspace)           |
| branding                                                                                                               | open — only the settings/marketplace surfaces carry the GNF lockup so far    |
| disabling itch leaves its native integration visible                                                                   | fixed at the card, Play and itch-install levels; unit-tested, not GUI-tested |
| official Hydra Cloud                                                                                                   | untested — no account/network in this workspace                              |

## Historical gates for `v1.0.0-beta.2`

These were the gates for that earlier milestone. They are history, not the
current release checklist; the current evidence is in `CHECKPOINTS.md`.

1. Typecheck, unit tests, seams, format and build pass.
2. itch plugin package is published in `gnf-extensions` and installs from the
   repository gate, or the bundled package states why it stays bundled.
3. Integrations matches plugin state; disabling hides controls without losing
   data (unit tests + manual check on a desktop build).
4. Bulk source import/export round-trips and is exercised against a live source.
5. Branding covers more than Settings (navigation, page headers, first-run).
6. Windows and Linux artifacts are checksum-verified; installer click-through is
   done on a real desktop before the release is called verified.

## Honest limits

- No display server in this workspace: no GUI click-through, no visual review of
  new styling, no packaged-app smoke run.
- The `plugin/provider-disabled` launch error travels the existing IPC error
  path; the game-details Play button was not tried with a disabled plugin.
- Windows builds are unsigned.
- The legacy bridge end-to-end updater run from a real `4.4.2-mi.19` build is
  still the only unverified migration step.
