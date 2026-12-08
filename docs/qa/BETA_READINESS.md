# GNF Launcher beta readiness — 2026-12-08

**Verdict: ready for beta testers on this machine, with the list of unproven
accounts below.** The app was built from `development` and driven as a real
Electron window: **42 checks passed at 100% and 42 at 125% scaling**, plus
41 on an unreachable-save-folder profile, 36 on a `GNF_SAVE_SYNC=0` build and
8 on an empty-library profile. Four UI defects the matrix and the reviews
exposed are fixed in this change set. Everything that needs a live Steam, GOG, Epic or itch.io
account — and everything that needs a real download — is still unproven.

- Build: `yarn build` from the commit that adds this report (fixes included;
  no packaging run — the window is the same `out/` tree the packaged app
  loads).
- Host: this Windows machine, one display, at the app's own minimum (1024×600)
  and at 1440×900, at 100% and 125% device scale.
- Profile: isolated temp directory (`GNF_PROFILE_DIR`, `GNF_PROFILE_MODE=separate`),
  seeded with three library records and a real save-sync folder. The user's own
  profile was never opened and no account was used.
- Harness: `scripts/qa/beta-matrix.mjs` — re-runnable, records pass/fail and
  writes the screenshots in `docs/screenshots/qa-2026-12-08/`.

## What a beta tester should try first

1. Launch the portable. Home should show the featured hero and Hot now cards;
   nothing should spin forever.
2. Open Library with no games: the telescope “Your library is empty” state.
3. Search from the top bar while in Library; the list should narrow as you type.
4. Settings → General: change the downloads path and the language, then restart.
5. Settings → Save sync: choose a folder you own, press “Test this location”,
   then back up one game from its Options → Save sync panel and restore it. A
   folder you cannot reach must say so in words, not just fail.
6. Integrations: sign in to GOG, confirm the window returns to GNF and owned
   games arrive with covers.
7. Link Steam and run one sync: owned games import, a second sync adds no
   duplicates, restart keeps them.
8. Version: there is no About screen in this build; the title bar reads `v1.0.5`.

## Runs and where the evidence lives

| Run                                                | Result    | Screenshots           |
| -------------------------------------------------- | --------- | --------------------- |
| 100% scale, seeded library + save folder           | **42/42** | `1x/`                 |
| 125% scale, same seed                              | **42/42** | `1.25x/`              |
| unmounted save folder (`--unreachable-folder`)     | **41/41** | `unreachable-folder/` |
| `GNF_SAVE_SYNC=0` build                            | **36/36** | `1x-no-save-sync/`    |
| empty library (`--empty-library`, that state only) | **8/8**   | `empty-library/`      |

Screens cover 14 surfaces per scale: Home, Library, Search results, the
filtered Catalogue, Game details, Extensions, Integrations, Downloads,
Leaderboards, Save sync, Settings/General, the 1024×600 minimum, and offline
Home and Library. Big Picture opens a separate window, and Emulation and
Compatibility are Settings subsections, so those three are not in the set.

Every run also writes a JSON report beside the screenshots
(`matrix-1x.json`, `matrix-1.25x.json`, `matrix-unreachable-folder.json`,
`matrix-1x-no-save-sync.json`, `matrix-empty-library.json`).

Re-run:

```bash
yarn build
node scripts/qa/beta-matrix.mjs --scale 1
node scripts/qa/beta-matrix.mjs --scale 1.25
node scripts/qa/beta-matrix.mjs --scale 1 --empty-library \
  --out docs/screenshots/qa-2026-12-08/empty-library \
  --report docs/screenshots/qa-2026-12-08/matrix-empty-library.json
node scripts/qa/beta-matrix.mjs --scale 1 --unreachable-folder \
  --out docs/screenshots/qa-2026-12-08/unreachable-folder \
  --report docs/screenshots/qa-2026-12-08/matrix-unreachable-folder.json
GNF_SAVE_SYNC=0 yarn build
node scripts/qa/beta-matrix.mjs --scale 1 --save-sync 0 \
  --out docs/screenshots/qa-2026-12-08/1x-no-save-sync \
  --report docs/screenshots/qa-2026-12-08/matrix-1x-no-save-sync.json
```

The harness needs a desktop session and a built `out/`; it is not a CI test. It
never touches the user's profile and removes its temp profile unless
`--keep-profile` is passed. Add `--previews` for 900px copies when inspecting.

## What was verified on the real window

Driven through the app's own UI over the Chrome DevTools Protocol; “fixture”
means the library records were seeded into the isolated profile, while the
app, renderer and IPC were real.

| Area                     | Result                                                                                                                                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First launch             | Lands on Home, no onboarding overlay, version `v1.0.5` in the title bar, sidebar and page render                                                                                                                                   |
| Home                     | Hero, catalogue cards, no service error, no stuck skeleton                                                                                                                                                                         |
| Empty library            | “Your library is empty” with the catalogue hint, zero cards — `empty-library/1x-02-library-empty.png`                                                                                                                              |
| Library with games       | 3 seeded games; art-less tiles carry the title; the long title stays inside its tile (text width and card bottom); no horizontal scroll                                                                                            |
| Search                   | Typing `Counter` narrows Library to the one matching game                                                                                                                                                                          |
| Catalogue                | 220,365 results, 61 filter controls; the “New on GNF: Recomps” promo is dismissed, the Genres filter (Accounting) narrows the grid to 34 results with one active chip, and no dialog is left over the shot; no horizontal overflow |
| Game details             | Opens from a library card, Play action present                                                                                                                                                                                     |
| Launch                   | Play on a seeded `custom` game started its executable (fixture marker file)                                                                                                                                                        |
| Extensions               | Its own panel with controls; a `?tab=plugins` deep link keeps Extensions highlighted in the sidebar                                                                                                                                |
| Leaderboards             | Renders the weekly board (period, podium, ranking table) while signed out                                                                                                                                                          |
| Integrations, signed out | Steam, Epic, RetroAchievements, RecomplAI, GOG and itch.io entry points with Sign in actions                                                                                                                                       |
| Downloads                | Empty state (“Such empty · You haven't downloaded anything…”) with a catalogue action, no skeleton                                                                                                                                 |
| Save sync, reachable     | Folder shown as **Reachable** with its full path; “Test this location” writes a probe and reads it back, twice; games list with per-game switches; one page title only                                                             |
| Save sync, unreachable   | Folder `Z:\…` shown **Unavailable** with “The folder is unreachable right now. Games still save locally… retry after reconnecting the drive.”                                                                                      |
| Settings navigation      | The global sidebar highlights Settings while Save sync is shown, and Integrations only on its own section; the section survives a reload                                                                                           |
| `GNF_SAVE_SYNC=0`        | No Save sync entry; `getSaveSyncDashboard` answers “No handler registered”; other sections intact                                                                                                                                  |
| Appearance               | The theme library explains it is empty; there is **no built-in light/dark switch** to test (themes are imported or created)                                                                                                        |
| Minimum size (1024×600)  | No horizontal overflow, no clipped sidebar items, filter field clear of the profile row, nav scrolls, sidebar keeps a full library row plus part of the next (56px list)                                                           |
| Sidebar at normal size   | Game list still fills the space above the profile row at 1440×900                                                                                                                                                                  |
| 125% scaling             | The same 42 checks pass; no clipped controls or overflow                                                                                                                                                                           |
| Offline, after a reload  | Home renders the featured hero and Continue card from cache with no skeleton and **no offline banner**; Library still shows its 3 cards                                                                                            |
| Renderer health          | No uncaught renderer exceptions during any run                                                                                                                                                                                     |

## What the run found, and what was fixed

1. **A library game without cover art was a nameless grey tile** — the card only
   uses the cover image; the title lives in `alt`. Imported and custom games
   without art were indistinguishable. Fixed: the placeholder now shows the
   game title, clamped to three lines. Also covered by the long-name check.
   `src/renderer/src/pages/library/library-game-card.{tsx,scss}`
2. **The Save sync page titled itself twice** (“Save sync” heading, then “Save
   sync” again in the panel). Fixed: the panel heading is now “Personal save
   backups”, the words its own paragraph uses.
   `settings-context-save-sync.tsx`
3. **At the window's own minimum height the library filter field slid under the
   profile row** (measured 26px overlap at 1024×600; the nav could not shrink).
   Fixed: the nav shrinks and scrolls first, the library block keeps the heading,
   search row and a game row with part of the next (56px list). `sidebar.scss`
4. **The global sidebar kept highlighting Integrations (or Extensions) after
   switching to another Settings section**, so the Save sync screen showed
   “Integrations” as the current page. The settings rail was local state while
   the sidebar reads the URL. Fixed: choosing a category writes `?tab=<id>` and
   sections without their own top-level entry keep Settings highlighted.
   `settings.tsx`, `sidebar.tsx`

Two corrections were to the harness rather than the app: the minimum window is
1024×600 (not 900×600), and `GNF_SAVE_SYNC` is a build-time switch, so it needs
its own build. A first pass also asserted “offline shows an error” while the
screenshot showed cached content; the check now states what is actually true
(error **or** cached cards, never a skeleton) and this report was corrected.

Kept as known cosmetic nits, not fixed: a playtime of exactly one minute reads
“1 minutes” (English `amount_minutes` has no singular key; a correct fix needs
plural keys across ~40 locales). Repro: seed a game with 60 000 ms of playtime
and open Library. The Downloads empty headline is the product's “Such empty”
copy; a tester may find it odd, but it is not a layout defect.

## Only fixture-level or unproven here

- **Steam**: no live account. Login, the hidden Store page, live protobuf
  answers and the local-file fallback were never run against Steam itself. The
  unit and fixture suites cover them; a real sync is the first tester task.
- **GOG**: no live sign-in. The callback window, code exchange and owned-library
  refresh are covered by `scripts/gog-auth-window.e2e.cjs` (a real-window run
  with its own fixtures), not by a real account.
- **Epic and itch.io**: entry points only; both need accounts (itch also needs
  the desktop app).
- **Install, update and uninstall**: a clean profile has no download source and
  the seeded library games count as installed, so there is no install flow to
  drive here; install, update and uninstall are unproven. Launch was proven
  with a seeded custom game.
- **Save snapshots (backup/restore)**: the folder probe is exercised twice, but a
  real per-game snapshot needs a save path chosen in the game's Options, and the
  game must be closed. Not driven here.
- **Artwork for imports**: the seeded Steam record has no stored artwork, so the
  tiles exercised the fallback; a real import's stored art was not verified.
- **Themes**: there is no built-in theme to switch to; only imported or created
  themes exist.
- **Leaderboard data**: the weekly board renders, but every row shows the same
  sample hours served to this environment; real ranking data needs accounts.
- **Achievements while signed out**: `/achievements` needs `objectId`, `shop`
  and `userId`; without them it stays on a skeleton, so it is not linked and not
  in the matrix.
- **About screen**: the build has none; the version is only in the title bar and
  the window title, so there is nothing else to open.
- **Offline** was emulated in the renderer (`Network.emulateNetworkConditions`),
  not by disabling the machine's adapter; the main process still had a
  connection. No offline banner exists — cached content is shown instead.

## Five manual checks for a person with accounts

1. Link a real Steam account and sync once; confirm owned games, artwork,
   search visibility, a second sync without duplicates, and a restart.
2. Sign in to GOG; confirm the window returns to GNF connected (no white page),
   owned games have covers and the supported actions, and cancelling leaves GNF
   disconnected with the previous games intact.
3. Install one game from the catalogue with a real download source, launch it,
   then uninstall it.
4. Save sync on two PCs through the same folder: back up on one, pull on the
   other, and confirm the conflict path asks instead of overwriting.
5. Theme: import a `.css` theme and switch to it, then back to the default.

The sidebar highlight bug is fixed and covered by the matrix
(“Global sidebar follows the Settings section on screen”); re-check it by
hand on any page you reach through Integrations or Extensions.

## First unfinished task for the next session

Drive the live Steam sync on the portable (the Store-session path is still
fixture-only), then the live GOG round trip, then repeat this matrix against the
packaged portable rather than the unpacked `out/` tree.
