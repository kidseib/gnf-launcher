# Backlog

Ordered work queue. Do not start an item whose dependency is open. Full design
reference: the reviewed planning document (architecture, provider matrix, plugin
spec, threat model, test strategy).

## M0 — Baseline and release identity (code complete; runtime gate open)

- [x] T-001 Merge upstream `0efc3fa..76cefb4` (hoster User-Agent fixes + 4.4.2)
- [x] T-003 Safe profile resolution + writability fallback (`profile-migration.ts`)
- [x] T-004 Independent appId/productName, own update feed, policy gate, portable guard
- [x] T-005 Fork CI + release workflows (Windows, Linux) with checksums
- [x] T-006 Seam checker + `docs/FORK.md` / `UPSTREAM_SYNC.md` / `PARITY.md`
- [x] T-007 Neutral renderer trust guard; Epic delegates; itch uses it
- [ ] T-008 **Run the baseline gate** on real Windows and Linux (blocking everything)
- [ ] T-009 Record test count + idle budget in `docs/baseline.md`
- [x] T-010 Verify portable from a writable and a read-only folder
      (`resolveUsableProfilePath` tests: writable portable root kept, read-only
      root falls back to the per-user profile, nothing is written into the
      read-only folder)
- [ ] T-011 Enable issues on the fork (repo settings — external action)

## M1 — Provider contract and identity

- [x] T-020 `ProviderAdapter` v1 + registry + capability declarations
- [x] T-021 Canonical identity + source merging (`LibraryGamePresentation.members`)
- [ ] T-022 Sync scheduler, backoff, offline queue, error taxonomy
- [x] T-023 Import progress + cancellation
- [ ] T-024 Typed preload bridge for provider/plugin namespaces (flag-guarded) — itch methods typed, plugin namespace pending
- [x] T-038 Plugin-aware Integrations: a store whose only owner is a disabled
      plugin shows a disabled card (no native controls) with a Plugins link,
      `openGame` reports `plugin/provider-disabled` instead of silently taking
      the native path, enabled plugin providers are listed under _Plugin
      providers_, and uninstalling hands the store back to the upstream
      integration (`getShopIntegrationOwnership` + tests)

## M2 — Plugin platform

- [x] T-030 Plugin host (`utilityProcess`) + capability broker
- [x] T-031 Manifest schema + Ed25519 verification + deterministic unzip
- [x] T-032 Lifecycle: install/update/rollback/uninstall/crash-loop breaker
- [x] T-033 Credential vault (`safeStorage`, tickets, audit log)
- [x] T-034 Signed index client, trust tiers, revocation
- [x] T-035 Plugins UI (Discover/Installed/Configure/Developer/Diagnostics) —
      repositories + catalogue, installed cards, settings form, unsigned/trusted
      keys, folder install and error cards; a GUI pass is still outstanding
- [ ] T-036 SDK package, `create-hydra-plugin`, templates, samples
- [ ] T-037 Malicious-plugin corpus (11 tests, must fail closed)

## M3 — Download source experience

- [x] T-080 Bulk source import: paste or TXT file, `#`/blank/comment lines
      ignored, dedupe against the list and itself, per-line validation and
      results, retry for failures (replaces its row), skipped rows hidden once
      they have a result, 500-line cap, three-at-a-time registration through
      the existing service, TXT export that imports back
      (`download-source-bulk.ts` + tests)
- [ ] T-081 Exercise the bulk round-trip against a live source service and a
      real TXT file on a desktop build

## M3 — itch.io as a real adapter

- [x] T-040 Add `"itch"` to `GameShop`; shop icon, filters, fallbacks
- [x] T-041 Idempotent migration `custom:itch-*` → `itch:*` (startup + resumable)
- [x] T-042 Installed detection via Butler caves; direct launch + playtime attribution
- [x] T-043 Update check (`CheckUpdate`/cave update ids) and explicit deep-link fallback
- [x] T-044 Artwork/metadata through the existing pipeline (owned-key cover → icon)
- [ ] T-045 Localise all itch strings; pass text-integrity CI — `library_itch` in 35 locales, settings text still English
- [ ] T-046 Key stored via vault; butler path persisted with hash — key is still session-only

## M7 — Free save sync

- [ ] T-070 `SaveBackend` interface + `folder` backend
- [ ] T-071 WebDAV backend (Nextcloud/ownCloud)
- [ ] T-072 SMB/NAS backend (credentials in vault)
- [ ] T-073 Syncthing folder index (snapshot browsing + rollback)
- [ ] T-074 `SaveLocationResolver` (Ludusavi → custom paths → provider hints)
- [ ] T-075 Conflict review UI + pre-restore backup + recovery flows
- [ ] T-076 Two-device + offline recovery test suite

## M4–M6 — Providers

- [ ] GOG (detection, launch, delegated install, flagged library sync)
- [ ] Xbox/Game Pass (launch/detection first; library behind app registration)
- [ ] Amazon Games (installed-only)
- [ ] Battle.net, EA, Ubisoft, Rockstar, Riot, Meta
- [ ] Minecraft, Roblox, RecompLauncher/emulator unification

## M2 — Branding and design system

- [x] T-082 In-app GNF lockup (`GnfBrand`) in the Settings rail and the
      Plugins marketplace header
- [ ] T-083 Design system beyond Settings: typography, page headers, first-run,
      notifications and loading states (`docs/GNF_DEVELOPMENT_DIRECTION.md`)
- [ ] T-084 Replace the remaining user-facing Hydra copy in the renderer without
      renaming official services (Hydra Cloud, upstream Hydra)

## Cross-cutting

- [ ] Account-optional mode: hide social surfaces without breaking shared services
- [ ] Portable profile in a sync folder → warning
- [ ] Plugin/provider settings rendered from JSON Schema
- [ ] Release notes template + `docs/release-notes/`
