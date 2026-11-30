# Feature parity checklist

Purpose: make "never remove a working upstream feature" enforceable. Status is
recorded per platform after an actual run — never assumed.

Legend: **inherited** = upstream code path untouched by this fork (still needs a
runtime check before a release); **verified** = exercised on that OS in this
fork with the result noted; **fork** = changed by us.

| Feature                                      | Windows   | Linux     | Notes                                                                                                                       |
| -------------------------------------------- | --------- | --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Library (add, collections, favourites, pins) | inherited | inherited |                                                                                                                             |
| Steam library/playtime/achievements import   | inherited | inherited |                                                                                                                             |
| Epic link / import / install / launch        | inherited | inherited | Linux uses legendary + managed runtime                                                                                      |
| Installed-game drive scan                    | inherited | inherited |                                                                                                                             |
| Playtime tracking (process watcher)          | inherited | inherited |                                                                                                                             |
| Custom artwork + SteamGridDB                 | inherited | inherited |                                                                                                                             |
| Desktop/Steam shortcuts                      | inherited | inherited |                                                                                                                             |
| Catalogue, reviews, ProtonDB                 | inherited | inherited |                                                                                                                             |
| Download manager (torrent + HTTP, debrid)    | inherited | inherited | Upstream hoster User-Agent fix now included                                                                                 |
| Hydra Classics (emulators, ROM folders)      | inherited | inherited |                                                                                                                             |
| RecompLauncher integration                   | inherited | inherited |                                                                                                                             |
| Achievements (Steam/Epic/RetroAchievements)  | inherited | inherited |                                                                                                                             |
| Hydra Cloud (saves, souvenirs, leaderboards) | inherited | inherited | Plan-gated upstream; see free-sync track                                                                                    |
| Big Picture mode                             | inherited | inherited |                                                                                                                             |
| Controller support                           | inherited | inherited |                                                                                                                             |
| Themes + theme editor                        | inherited | inherited |                                                                                                                             |
| 30+ languages                                | inherited | inherited | `library_itch` added to all 35 locales; itch settings text still English                                                    |
| Portable build                               | **fork**  | **fork**  | Profile beside executable; no self-update                                                                                   |
| Independent appId + own updater              | **fork**  | **fork**  | `docs/FORK.md`                                                                                                              |
| itch.io library import                       | **fork**  | **fork**  | `shop: "itch"`, dedupe, progress/cancel, cave install state, direct launch, cover art. Unit-verified only; no runtime check |
| Social features (friends, chat, screenshots) | inherited | inherited | Account-optional work is planned                                                                                            |

Update a row only after running it. Untested rows stay `inherited`.
