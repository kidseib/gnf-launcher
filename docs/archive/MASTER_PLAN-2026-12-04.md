# MASTER_PLAN — Hydra More Integrations

**Fork:** `kidseib/hydra-more-integrations` · **Upstream:** `hydralauncher/hydra` (MIT)
**Current base:** upstream `76cefb4` (v4.4.2) · **Fork version:** `4.4.2-mi.1`
**Last revised:** 2026-11-30 · **Status:** M0 code complete; M1 contract + M3 itch adapter landed and code-verified. Runtime/packaging gate still open (see §7).

This file is the living plan. The full architecture study, provider feasibility
matrix, plugin SDK specification, security threat model and test strategy live in
the reviewed planning document (see `docs/BACKLOG.md` for the link and the
working backlog).

---

## 0. Non-negotiables

1. **Never lose an upstream feature.** No removals to make a change easier.
2. **Never install an official Hydra build over this fork** (and never the reverse).
3. **No mandatory account or subscription** for local features (library, downloads,
   playtime, emulators, themes, Big Picture, saves).
4. **Never silently overwrite saves**; never sync a live database.
5. **No auth/DRM/anti-cheat bypass.** Prefer official APIs, local manifests and
   the vendor's own client.
6. **Plugins are not trusted code.** `vm`/process separation alone is not a
   security boundary (§6).
7. **Report only what was actually run.** Unverified stays "unverified".

---

## 1. Audit findings → resolution status

| ID   | Finding                                                                        | Severity | Status                                                                         |
| ---- | ------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------ |
| F-01 | Build published to `hydralauncher/hydra`; updater would install official Hydra | S1       | **Fixed in code** — own feed (`branding.ts`), policy rejects non-fork versions |
| F-02 | Shared `appId` collides with official install                                  | S1       | **Fixed in code** — `gg.hydra.moreintegrations` + productName                  |
| F-03 | Portable builds offered self-update they cannot apply                          | S1       | **Fixed in code** — `isPortableBuild` short-circuits, policy ignores portable  |
| F-04 | AppImage/profile in read-only location crashed before any window               | S1       | **Fixed in code** — writability probe + per-user fallback                      |
| F-05 | Portable profile puts credentials/LevelDB on removable/synced media            | S1       | Partly mitigated (marker + documented); encryption track in M7                 |
| F-06 | `isStaging` divergence unrecorded                                              | S3       | Documented in `docs/FORK.md`                                                   |
| F-07 | itch games stored as `shop: "custom"` — no artwork/metadata/installed state    | S1       | **Fixed in code** — `shop: "itch"`, coverage art, cave install state (M3)      |
| F-08 | itch import can create duplicate entries                                       | S1       | **Fixed in code** — canonical key + contract dedupe; legacy key removed        |
| F-09 | itch "launch" is `itch://install…&launch`; no playtime attribution             | S1       | **Fixed in code** — executable launch through `launchGame`; deep link fallback |
| F-10 | itch API key travels through IPC, not persisted in a vault                     | S1       | Partial — guard + no retention; vault in M2                                    |
| F-11 | Provider guard misappropriated (`assertTrustedEpicSender` for itch)            | S1       | **Fixed in code** — shared neutral guard, Epic delegates                       |
| F-12 | Import has no progress or cancellation                                         | S2       | **Fixed in code** — staged progress events + abortable butler session          |
| F-13 | Import failure swallowed and generic                                           | S2       | Partial — concurrent-import message clarified                                  |
| F-14 | New UI strings not localised                                                   | S2       | Partial — `library_itch` in all 35 locales; itch settings text still English   |
| F-15 | Artwork pipeline unused for itch                                               | S2       | **Fixed in code** — owned-key cover becomes the library icon/artwork           |
| F-16 | Fork CI pointed at upstream publish targets                                    | S3       | **Fixed** — fork CI + own release workflows                                    |
| F-17 | Fork issues disabled                                                           | S3       | External action needed (repo settings)                                         |
| F-18 | Divergence undocumented                                                        | S3       | **Fixed** — `docs/FORK.md`, `docs/UPSTREAM_SYNC.md`                            |

---

## 2. Decisions (previously open, now binding)

| #   | Decision               | Resolution                                                                                                                                                                 |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1 | Install identity       | **Independent `appId` + productName**, with **zero-copy profile adoption** (never duplicate a live LevelDB). `MI_PROFILE_MODE=separate` for a physically separate profile. |
| D-2 | Plugin isolation       | One `utilityProcess` host per plugin, capability broker in main, signed packages. `vm` alone is explicitly rejected as a boundary.                                         |
| D-3 | Provider shipping form | Core adapters first (prove contract) → optional/community providers as plugins. No rewrite of Steam/Epic.                                                                  |
| D-4 | Save-sync default      | Opt-in per game, default **off**; Hydra Cloud remains available but not required.                                                                                          |
| D-5 | itch timing            | Proper adapter in M3, before provider expansion.                                                                                                                           |
| D-6 | Public posture         | Issues enabled + public plugin index after M2.                                                                                                                             |

---

## 3. Milestones

| ID  | Milestone                                                                              | Status            | Notes                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Baseline, drift recovery, release plumbing                                             | **Code complete** | Upstream merged; identity/policy/profile/guards/CI/docs landed. Linux build/typecheck/test green; Windows runtime gate open.                                |
| M1  | Provider contract, identity/merge, hardened IPC seams                                  | **In progress**   | `ProviderAdapter` v1 + registry + identity/merge/import progress/cancel landed; scheduler and plugin bridge still open.                                     |
| M2  | Plugin host, SDK, security model, Plugins UI                                           | **In progress**   | Capability broker, Ed25519, vault, rollback, templates and trusted repository catalog/install landed; revocation and full Discover/Diagnostics tabs remain. |
| M3  | itch → real adapter; Steam/Epic equivalence proof                                      | **In progress**   | `shop: "itch"`, migration, installed detection, direct launch, artwork, i18n landed and unit-verified; runtime smoke open.                                  |
| M4  | GOG, Xbox/Game Pass, Amazon (installed-only)                                           | Not started       | A/B-class providers                                                                                                                                         |
| M5  | Battle.net, EA, Ubisoft, Rockstar, Riot, Meta                                          | Not started       | Client-delegated, disclosure + kill switches                                                                                                                |
| M6  | Minecraft, Roblox, RecompLauncher, emulator unification                                | Not started       | Optional surfaces                                                                                                                                           |
| M7  | Free save sync backends (folder, WebDAV, SMB, Syncthing index, Drive/OneDrive/Dropbox) | Not started       | Reuses `cloud-save/*` + Ludusavi + native guardrails                                                                                                        |
| M8  | Platform polish, Big Picture, release verification                                     | Not started       | Windows + Linux artifacts, checksums, notes                                                                                                                 |

---

## 4. Free save sync (replaces paid-only dependency)

**Reuse, don't rebuild.** `src/main/services/cloud-save/*` already implements
snapshots, aggregate hashing, conflict analysis, pre-restore verification, custom
paths, launch guards and emulator providers; `ludusavi/config.yaml` already points
at the Ludusbroxas manifest (PCGamingWiki-derived). The native module
(`native/hydra-native/src/cloud_save/*`) owns hashing and snapshot guardrails.

Add a backend layer, not a second engine:

| Backend           | Transport                  | Notes                                                                     |
| ----------------- | -------------------------- | ------------------------------------------------------------------------- |
| `folder`          | any local/UNC path         | Covers Google Drive / OneDrive / Dropbox desktop folders, USB, NAS mounts |
| `webdav`          | HTTPS WebDAV               | Nextcloud/ownCloud/self-hosted; credentials in vault                      |
| `smb`             | SMB share                  | Credentials in vault; Linux via gio mount                                 |
| `syncthing-index` | watches a Syncthing folder | Does **not** drive Syncthing; indexes snapshots for UI/rollback           |
| `hydra-cloud`     | existing API               | Optional, never required                                                  |

Rules: per-game opt-in; pre-launch pull / post-exit push; offline queue;
encryption for non-Hydra backends; cross-OS path mapping through the resolver;
versioned backups; never write into a game directory while it is running; detect
and warn when the vendor's own cloud save is also enabled; conflict → user
decision, never automatic.

---

## 5. Provider plan (summary)

Required: Amazon Games, Battle.net, EA App, Epic, GOG, Meta, Riot, Rockstar,
Steam, Ubisoft, Xbox/Game Pass, itch.io. Optional: Minecraft, Roblox,
RecompLauncher, emulators.

Classes: **A** official API/artifact · **B** client-delegated local surface ·
**C** community/undocumented · **D** not feasible without bypassing auth/DRM.

| Provider       | Class | Realistic scope                                                                                                                   |
| -------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------- |
| Steam          | A     | Existing; keep untouched                                                                                                          |
| Epic           | A     | Existing (legendary + managed runtime); keep untouched                                                                            |
| itch.io        | A     | Fix to real shop, installed state, direct launch, updates, artwork                                                                |
| GOG            | B/C   | Local `.info`/registry detection, launch, client-delegated install; library sync via documented-but-unofficial endpoints, flagged |
| Xbox/Game Pass | B/C   | Launch + detection; library needs Microsoft app registration (external blocker)                                                   |
| Amazon Games   | B     | Installed-only detection, delegated install/launch; no library API exists                                                         |
| Battle.net     | B     | `product.db` detection, Agent local API for install/update/launch; no library API                                                 |
| EA App         | B/C   | Heuristic detection only; disclose low confidence                                                                                 |
| Ubisoft        | B     | Registry detection, `uplay://` launch/install                                                                                     |
| Rockstar       | B     | Registry/launcher detection, `rockstar://`                                                                                        |
| Riot           | B     | Install metadata + `riotclient://`; never touch Vanguard                                                                          |
| Meta (PC VR)   | B     | Oculus manifests + Link launch; no store library API                                                                              |
| Minecraft      | B     | Launcher detect/launch, world save hints                                                                                          |
| Roblox         | C/D   | Detect + URI launch only; not a storefront                                                                                        |

No fake achievement surfaces: only Steam, Epic and RetroAchievements have real
integrations; everything else shows "unavailable" with a reason.

---

## 6. Plugin platform (security-first summary)

- Package: `*.hydraplugin` (deterministic ZIP) + `manifest.json` + Ed25519
  `package.sig`; content hashing; immutable reverse-DNS ids.
- Runtime: dedicated `utilityProcess` per plugin; no `require`, `process`,
  `fs`, `electron`, `ipcRenderer`, no WASM in the plugin realm; capability broker
  validates every call in main; heap/time limits; crash-loop breaker.
- Capabilities: `provider:<shop>`, `library:read`, `library:write:<shop>`,
  `launch:process`, `credentials:own`, `network:https:<hosts>`,
  `filesystem.read/write` (scoped), `events:<closed vocabulary>`,
  `ui:settings-panel`. Consent at install; re-consent when an update adds one.
- Why `vm` alone is insufficient: a same-process `vm` context shares the event
  loop, heap and any leaked host reference; isolation requires a separate OS
  process **and** a capability-checked message boundary **and** signed packages.
- Registry: signed index, trust tiers (official / verified publisher / unsigned
  dev-only), revocation list, rollback to last-good, safe mode.
- UI: Discover, Installed, Configure, Developer (load unpacked, hot reload),
  Diagnostics (redacted logs, disable-all).
- Independent lifecycle: install/update/disable/uninstall without a launcher
  release and without a core rewrite; adapters reuse `library-sync`, artwork,
  playtime and launch services.

---

## 7. Baseline gate (definition of green)

Run on Windows x64 and Linux x64 with Node 22 and Rust stable:

1. `yarn install --frozen-lockfile`
2. `yarn check:seams`
3. `yarn typecheck` (node + web)
4. `yarn test` (record the count as the regression floor)
5. `yarn format-check`
6. `yarn build` and `yarn build:unpack`
7. `yarn build:win` (installer + portable) / `yarn build:linux` (AppImage + deb)
8. Fresh-profile smoke: window paints, DB created, Steam connect opens, Epic auth opens
9. Upgrade smoke: official 4.4.2 profile adopted in place, library/settings intact
10. Portable smoke: writable folder works; read-only folder degrades with a log line

**Current evidence (Linux cloud workspace, Node 24, no display server), M0 + M1/M3 slice:**

- Steps 1–5 verified: `check:seams` **15/15**, `typecheck` (node + web) exit 0,
  `test` **2972 tests / 2956 pass / 0 fail / 16 skipped**, `lint` exit 0
  (0 errors, 78 pre-existing warnings), `format-check` clean.
- Step 6 partly verified: `yarn build` (electron-vite) exit 0 with `out/main`,
  `out/preload`, `out/renderer` produced. `yarn build:unpack` not run.
- Step 7 **blocked in this VM**: the Rust addon compiles (`hydra-native.node`,
  21 MB), but the post-build Electron load check needs glib/GTK/NSS system
  libraries that cannot be installed (no root, `no new privileges`).
  `electron-builder --linux` additionally cross-builds the Windows Epic helper
  and stops without a mingw linker. No AppImage/deb was produced.
- Steps 8–10 **not run**: no display server, no vendor clients, no Windows host.
- **No artifact was published.** Packaging gates did not pass.
- `release-linux.yml` / `release-windows.yml` now install the Rust
  `x86_64-pc-windows-gnu` target and the mingw cross toolchain their packaging
  step needs; both workflows remain unexecuted.

---

## 8. Release policy

- Branches: `main` (integration), `feature/*`, `sync/upstream-*`, `release/*`.
  Never force-push `main` or release branches.
- Versions: `<upstream>-mi.<n>`. Tags: `mi-v4.4.2-mi.1`.
- Artifacts: Windows NSIS `.exe` + portable `.exe`; Linux AppImage + `.deb`;
  `SHA256SUMS.txt` attached; release notes in `docs/release-notes/`.
- Publish only after checksum verification; never publish a failed or unverified build.
- Daily upstream watcher opens a PR; conflicts fail the job instead of pushing.

---

## 9. External blockers and honest limits

| Item                                      | Blocker                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Xbox/Game Pass library import             | Requires Microsoft app registration/approval                                                                          |
| GOG/Amazon/Battle.net library enumeration | No public API; client-delegated or unavailable                                                                        |
| Windows executable signing                | Needs a code-signing certificate (not present)                                                                        |
| macOS builds                              | Upstream ships unsigned only; out of scope                                                                            |
| Headset/VR verification                   | No VR hardware in CI                                                                                                  |
| Vendor API drift                          | C-class surfaces can break; kill switches + disclosure required                                                       |
| This workspace                            | Linux only, no display server, no vendor clients — packaged runtime smoke runs in GitHub Actions on Windows and Linux |
| Local packaging                           | No root locally: Electron's glib/GTK/NSS libraries and mingw-w64 are provided by the release runners                  |
| Pushing the checkpoint                    | Resolved with a temporary repository deploy key; `mi-v4.4.2-mi.11` is pushed and published                            |

---

## 10. Backlog

See `docs/BACKLOG.md` for the ordered task list and `docs/CHECKPOINTS.md` for the
rollback points.

---

## 11. Implementation status at `mi.11` (2026-12-01)

Implemented in this checkpoint:

- Local-first library preferences for all five core shops: visibility,
  concealment, favorites, pins, collections, custom artwork and removal all
  write locally first. Signed-out users can use collections and hidden games.
- Bulk hide/restore/favorite/remove-only actions for the games currently shown.
- Provider resync skips user-removed records and preserves hidden flags.
- Plugin store, signed package validation, utility-process host with a
  JSON-only context bridge, install/update/enable/disable/rollback/remove UI,
  permissions display, schema-driven settings form and `hydra.settings.get()`,
  example package, signing tool and `docs/PLUGINS.md`.
- Trusted remote repositories: strict HTTPS/loopback index validation, 2-minute
  cache with explicit refresh, SHA-256 package pinning, mandatory trusted
  signature, Hydra compatibility bounds, downgrade rejection, exact permission
  approval before install, manifest/index consistency, automatic restoration of
  the previous package on a failed update, and removal of plugin credentials and
  settings on uninstall. The Plugins UI lists repository state, catalogue
  permissions, versions, compatibility and last error. Publisher index template
  and instructions live in `examples/plugins/repository`.
- Repository installs are covered by a real local HTTP fixture with signed ZIP
  packages: index fetch, permission gate, bad hash, incompatible version,
  unsigned package, successful update + rollback, failed update restoration and
  uninstall residue.
- Automatic Butler detection/official install and OS-vault API-key retention for
  itch.io; no manual executable picker.
- Free per-game Save Sync using Ludusavi, folder-backed personal storage,
  post-exit snapshots and mandatory pre-restore safety snapshots.

Still not implemented (do not report as complete):

- Repository revocation/safe mode, fully custom plugin HTML panels,
  background plugin sync, and plugin-owned install/launch actions.
- Moving itch.io itself into a plugin; the native provider remains supported.
- Direct Google Drive/OneDrive/Dropbox OAuth, WebDAV/SMB clients, LAN pairing and
  at-rest encryption for Save Sync.
- Amazon Games, Battle.net, EA, GOG, Meta, Riot, Rockstar, Ubisoft, Xbox/Game
  Pass and RecompLauncher providers. The current upstream core supports Steam,
  Epic, itch.io, custom and LaunchBox only.
- Windows code signing and macOS packaging.

The plugin section in §6 describes the target design; the `mi.11` SDK exposes a
smaller closed capability set (library read/import, scoped HTTPS, own
credentials/storage). Read `docs/PLUGINS.md` for the exact supported surface.
