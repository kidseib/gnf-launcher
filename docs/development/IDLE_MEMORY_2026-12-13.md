# Idle memory — 2026-12-13

Session base `2ef2ab6` (1.0.13), work on `development`. No release, tag or
`main` movement.

**Reported:** about 600 MB of RAM while the launcher sits on its start screen.

## What was holding the memory

The production renderer build produced one JavaScript chunk of 9,849 kB and one
stylesheet of 1,283 kB, and `index.html` pointed at that single chunk.
`src/renderer/src/main.tsx` imported all 27 screens statically, and every window
(main, friends, chat, game-launcher, auth, achievement notification, Big Picture)
loads the same `index.html`. Each window therefore parsed the whole launcher —
every screen, the complete Big Picture app, the TipTap rich-text editor, the
chart and video libraries and the Sentry replay code — while idle on Home.

Checked and not the cause: the friends, chat, notification and screenshot-sound
windows are created on demand and destroyed after use; the library grid is
already virtualised; the disk image cache already prunes with an LRU pass; the
main-process timers at idle only poll game state and installers.

## What changed

- `src/renderer/src/main.tsx`: only `Home` and the shared shell stay eager. Every
  other screen and every Big Picture screen is `React.lazy` behind
  `SuspenseWrapper`, so its chunk is fetched the first time the route opens.
  Layout, styling and the start screen are unchanged.
- `src/renderer/src/components/index.ts` no longer re-exports the TipTap editor,
  `RichTextContent` or `RichTextLimit`. The barrel is in the entry bundle, so
  re-exporting them loaded the editor in every window. The three importers
  (`review-form`, `review-reply-composer`, `game-reviews`) import the modules
  directly.
- `src/renderer/src/hooks/processed-image-cache.ts` (new): the renderer's
  processed-image path cache is bounded at 500 entries with least-recently-used
  eviction. A miss re-asks main, which serves the file it already converted.
  Covered by `use-processed-image.test.ts`.

## Measured — same production build, start-screen payload

| Item                       | Before               | After                  |
| -------------------------- | -------------------- | ---------------------- |
| JavaScript parsed at start | 9,849 kB, 1 chunk    | 5,514 kB, 36 modules   |
| CSS parsed at start        | 1,283 kB             | 264 kB                 |
| TipTap editor in the entry | yes, 556 kB chunk    | no, loads with reviews |

The remaining 5,514 kB is the shared shell: React, the router, Redux, i18n with
every locale, Sentry, the UI kit the sidebar and title bar use, and the scan
context. That is close to the floor for this architecture without splitting the
shared component barrel, which is a separate change.

## What was not measured

Process RSS was not measured. This workspace has no display server, so the
Electron app and a browser could not run: not the main process, the GPU helper,
the network service or the renderer's private working set. The 600 MB figure is
the owner's. Measure it on Windows with:

```powershell
Get-Process 'GNF Launcher' | Select-Object Id, ProcessName,
  @{n='WS_MB';e={[math]::Round($_.WorkingSet64/1MB)}},
  @{n='Private_MB';e={[math]::Round($_.PrivateMemorySize64/1MB)}} |
  Sort-Object WS_MB -Descending
```

Part of any Electron total is baseline: one GPU process, one network service
and the main process are fixed costs, and decoded cover art adds more. The
saving is in the renderer, not in the GPU process.

## Verification

- `typecheck:web` exit 0, `check:seams` 22/22, release-channel check pass.
- New cache test 2/2; Prettier and ESLint clean on the changed files.
- `electron-vite build` exit 0.
- **No GUI click-through and no packaged run.** Browsing, game details,
downloads and the update banner were not exercised by hand.
