# GNF Launcher beta readiness — 2026-12-08

**Verdict: ready for beta testers on this machine, with the list of unproven
accounts below.** The app was built from `development` and driven as a real
Electron app: 33 checks at 100% and 33 at 125% scaling passed, plus 31 on a
`GNF_SAVE_SYNC=0` build. Four defects the run exposed were fixed in the same
commit. Everything that needs a live Steam, GOG, Epic or itch.io account — and
everything that needs a real download — is still unproven.

- Build: `yarn build` from `4d14250ec` + the fix commit below (no packaging run;
  the window is the same `out/` tree the packaged app loads).
- Host: this Windows machine, one display, app window at its own minimum
  (1024×600) and at 1440×900, 100% and 125% (`--force-device-scale-factor`).
- Profile: isolated temp directory (`GNF_PROFILE_DIR`, `MI_PROFILE_MODE=separate`),
  seeded with three library records and a real save-sync folder. Your own
  profile was never opened and no account was used.
- Harness: `scripts/qa/beta-matrix.mjs` — relaunchable, records pass/fail and
  writes the screenshots in `docs/screenshots/qa-2026-12-08/`.

## What a beta tester should try first

1. Launch the portable. Home should show the featured hero and Hot now cards;
   nothing should spin forever.
2. Open Library with no games: the telescope empty state, not a blank panel.
3. Search from the top bar while in Library; the list should narrow as you type.
4. Settings → General: change the downloads path and the language, then restart.
5. Settings → Save sync: choose a folder you own, press “Test this location”,
   then back up one game and restore it. A folder you cannot reach must say so
   in words, not just fail.
6. Sign in to GOG from Integrations, confirm the window returns to GNF (not a
   white page) and the owned games arrive with covers.
7. Link Steam (Settings → Integrations) and run one sync: owned games import,
   second sync adds no duplicates, restart keeps them.
8. About/version: the title bar reads `v1.0.5`.

## What was verified here, and how

Every row was driven through the app's own UI over the Chrome DevTools
Protocol, not through unit tests. “Fixture” means the library records were
seeded into an isolated profile; the app, renderer and IPC were real.

| Area                    | Result                                                                                                                                                                    | Evidence                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| First launch            | Home, no onboarding overlay, version `v1.0.5` in the title bar                                                                                                            | `1x-01-home.png`                                      |
| Home                    | Hero, 12 catalogue cards, no service error, no stuck skeleton                                                                                                             | `1x-01-home.png`                                      |
| Library, empty          | “Your library is empty” with the catalogue hint                                                                                                                           | `1x-02-library.png` (first run, empty profile)        |
| Library, with games     | 3 seeded games render; art-less tiles now show the game title; long title stays inside the tile; no horizontal scroll                                                     | `1x-02-library.png`, `1.25x-02-library.png`           |
| Search                  | Typing `Counter` narrows Library to the one matching game                                                                                                                 | `1x-03-search.png`                                    |
| Catalogue               | 220,365 results, 61 filter controls, first page renders, no horizontal scroll                                                                                             | `1x-04-catalogue.png`                                 |
| Game details            | Opens from a library card, Play action present                                                                                                                            | `1x-05-game-details.png`                              |
| Launch                  | Play on a seeded `custom` game actually started its executable (fixture writes a marker file)                                                                             | harness check, no screenshot                          |
| Extensions              | Section renders with Build/Load/Browse/Installed (3)                                                                                                                      | `1x-06-extensions.png`                                |
| Save sync               | Settings entry beside Extensions; seeded folder shown as **Reachable** with its full path; games list with per-game switches; no horizontal overflow; one page title only | `1x-07-save-sync.png`, `1.25x-07-save-sync.png`       |
| `GNF_SAVE_SYNC=0` build | No Save sync entry, no `getSaveSyncDashboard` handler (`No handler registered`), other sections intact                                                                    | `1x-no-save-sync/07-settings-no-save-sync.png`        |
| Appearance              | Empty theme library explains itself; there is **no built-in light/dark switch** to test (themes are imported/created)                                                     | `1x-08-settings-general.png`                          |
| Minimum size (1024×600) | No horizontal overflow; sidebar filter field is fully visible above the profile row (this failed before the fix); nav scrolls instead of overlapping                      | `1x-09-min-window.png`                                |
| 125% scaling            | Same 33 checks pass; layout identical, no clipped controls                                                                                                                | all `1.25x-*` shots                                   |
| Offline                 | After a reload with the network cut, Home shows its honest error state and Library still lists local games                                                                | `1x-10-offline-home.png`, `1x-11-offline-library.png` |
| Renderer health         | No uncaught exceptions during any run                                                                                                                                     | harness check                                         |

## What the run found, and what was fixed

1. **A library game without cover art was a nameless grey tile** — the card only
   uses the cover image and the title lives in `alt`. Imported/custom games
   without art were indistinguishable without hovering. Fixed: the placeholder
   now shows the game title (clamped to three lines), which is also what the
   long-name check exercises. `src/renderer/src/pages/library/library-game-card.{tsx,scss}`
2. **The Save sync page titled itself twice** (“Save sync” page heading, then
   “Save sync” again in the panel). Fixed: the panel heading is now
   “Personal save backups”, the words the paragraph already used.
3. **At the window's own minimum height the library filter field slid under the
   profile row** (measured 26px overlap at 1024×600; the nav could not shrink).
   Fixed: the nav shrinks and scrolls before the library block collapses, and
   the block keeps the heading + search row. `sidebar.scss`
4. **The docs' matrix itself** was wrong twice and was corrected, not the app:
   the minimum window is 1024×600 (900×600 is below Electron's `minWidth`), and
   `GNF_SAVE_SYNC` is a build-time switch, so it needs its own build to test.

Kept as a known cosmetic nit, not fixed: a playtime of exactly one minute reads
“1 minutes” (English `amount_minutes` has no singular key). A correct fix needs
plural keys in all 40 locales, which is translation work rather than a beta
blocker. Repro: seed a game with 60 000 ms of playtime and open Library.

## Only fixture-level or unproven here

- **Steam**: no live account. Login, the hidden Store page, the live protobuf
  answers and the local-file fallback were never run against Steam itself. The
  unit and fixture suites cover them; a real sync is the first thing a tester
  should do.
- **GOG**: no live sign-in. The callback window, the code exchange and the
  owned-library refresh are covered by `scripts/gog-auth-window.e2e.cjs` (its
  own real-window run) but not by a real account.
- **Epic and itch.io**: not exercised; both need accounts and the itch desktop
  app.
- **Install, update and uninstall**: the catalogue has no download source on a
  clean profile, so a game cannot actually be installed here. The Matrix
  verifies the honest “No downloads available” state instead. Launch was proven
  with a seeded custom game; uninstall/removal was not driven.
- **Artwork for imports**: the seeded Steam record had no stored artwork, so
  the tiles exercised the fallback. The artwork API itself answered with real
  icon/hero/logo URLs during the run, but a real import's stored artwork was not
  verified.
- **Theme switching**: there is no built-in theme to switch to; only imported
  or created themes exist. The empty state renders honestly.
- **Achievements while signed out**: `/achievements` is a detail route that
  needs `objectId`, `shop` and `userId`; opening it without parameters leaves a
  skeleton, which is why it is not in the matrix and not linked from the
  sidebar.
- **One navigation-state quirk**: arriving at Settings via Extensions and then
  choosing another Settings section leaves the global sidebar highlighting
  Extensions. Reachable, cosmetic, not changed.
- **Offline** was emulated in the renderer (`Network.emulateNetworkConditions`),
  not by pulling the machine's network cable; the main process still had a
  connection.

## Five manual checks for a person with accounts

1. Link a real Steam account and sync once; confirm owned games, artwork,
   search visibility, a second sync without duplicates, and a restart.
2. Sign in to GOG; confirm the window returns to GNF connected (no white page),
   owned games have covers and the supported actions, and cancelling the window
   leaves GNF disconnected with the previous games intact.
3. Install one game from the catalogue with a real download source, launch it,
   then uninstall it.
4. Save sync on two PCs through the same folder: back up on one, pull on the
   other, and confirm the conflict path asks instead of overwriting.
5. Theme: import a `.css` theme and switch to it, then back to the default.

## First unfinished task for the next session

Drive the live Steam sync on the portable (the Store-session path is still
fixture-only), then the live GOG round trip, then repeat this matrix against the
packaged portable rather than the unpacked build.
