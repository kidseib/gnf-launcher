# Achievements screen — test build and evidence

Date: 2026-12-10
Branch: `development`
Code tested: `10aede130` plus the small changes in this commit.
Screenshots: `docs/screenshots/achievements-qa-2026-12-10/`

## What was tested

The real achievement page components, rendered in Chromium with a mocked
Electron IPC bridge (the project's `tools/visual-qa` harness). This is
**renderer QA**, not an installed Electron app run: the sandbox has no display
and the production bundle could not be built here (see "What could not be
done"). The game used is Steam 620 (Portal 2) with 20 achievements, 12 unlocked
and 8 locked, all from the harness fixtures.

## Steps to repeat

```bash
corepack yarn install --frozen-lockfile --ignore-scripts
npx vite --config tools/visual-qa/vite.config.ts --host 0.0.0.0 --port 3000
```

Open one of these (the part after `#` is the app route):

| Case                      | URL query before `#`     |
| ------------------------- | ------------------------ |
| Normal list               | (none)                   |
| Failed request            | `?qa-achievements=error` |
| Game with no achievements | `?qa-achievements=empty` |
| One very long description | `?qa-achievements=long`  |

All four use `#/achievements?objectId=620&shop=steam&title=Portal%202`.
To see the old code, check out the parent commit in a worktree and repeat:

```bash
git worktree add --detach ../before-fix 6d6ff95a5
```

## The bug, reproduced on the old code

Two faults, both visible in the old build:

1. **Grey page that never loads.** When the achievement request fails (the API
   returned 401 `auth/invalid-token` from this sandbox), the old code swallowed
   the error and left `achievements` null. The page stayed on grey skeleton
   blocks forever, with no message and no retry.
   Screenshot: `09-before-grey-skeleton.png`.
2. **Clicking an achievement opened a blank box.** The souvenir thumbnail opened
   `FullscreenMediaModal`, which showed only the souvenir image. With no text
   and an image that does not load, the result is an empty dark box.
   Measured in the old build: overlay present, `textContent` = `""`,
   `img.naturalWidth` = 0. Screenshot: `08-before-blank-box.png`.

The old list itself was not greyed; the greyed state was the stuck skeleton in
fault 1.

## What the fixed build does

| Case                                     | Result                                                                                                                                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Normal list                              | 12 / 20, 60%, progress bar, unlocked rows with colour icon, check mark, unlock date, souvenir thumbnail and unlock percentage. Screenshot `01-list-fixed.png`.                                                    |
| Click an unlocked achievement            | Panel opens with name, description, icon, unlock date, "78.4% of players unlocked this achievement", points and the souvenir image. Screenshot `02-detail-fixed.png`.                                             |
| Same click when the souvenir image fails | Panel still shows name, description, icon, date and progress, plus "The souvenir image could not be loaded." No empty box. Screenshot `03-detail-image-missing-fixed.png`.                                        |
| Locked achievements                      | Grey icon (on purpose, means locked), no souvenir button, no unlock date, unlock percentage still shown. A hidden locked one shows "Hidden achievement / Click to reveal". Screenshot `04-locked-list-fixed.png`. |
| Game with no achievements                | "0 / 0", 0%, and "This game has no achievements." (the old text said "No achievements match your search" with no search active). Screenshot `05-no-achievements-fixed.png`.                                       |
| Very long description (492 characters)   | Whole text is shown in the panel, the panel scrolls if needed, nothing is cut off or outside the window. Screenshot `06-long-description-fixed.png`.                                                              |
| Failed request                           | "Achievements could not be loaded. Check your connection and try again." with a **Try again** button. No skeleton stays on screen. Screenshot `10-after-error-message.png`.                                       |

## Changes in this commit

- `achievement-detail.ts` / `achievement-detail-modal.tsx`: the panel now also
  shows the global unlock percentage and the achievement points.
- The panel header no longer repeats the description (it is in the panel body).
- `achievement-list.tsx`: an empty list says "This game has no achievements."
  unless a search or filter is active.
- `tools/visual-qa`: a `/achievements` route and achievement fixtures
  (`default`, `error`, `empty`, `long`) so this can be repeated.

## Checks run here

| Check                                             | Result                                               |
| ------------------------------------------------- | ---------------------------------------------------- |
| `npm run typecheck` (node + web)                  | exit 0                                               |
| `npm test`                                        | 3445 tests, 3423 pass, 0 fail, 22 skipped, exit 0    |
| `npx prettier@3.6.2 --check` on the changed files | exit 0, "All matched files use Prettier code style!" |
| Renderer QA (10 screenshots)                      | each one looked at; results in the table above       |

## What could not be done

- **No installer or production bundle from this sandbox.** `npm run build` and
  `npx electron-vite build` are killed during the renderer chunk phase: the
  sandbox has 3 GB RAM and no swap. The main and preload bundles build; the
  renderer with the obfuscator does not fit. A real test build has to come from
  CI (`Build` workflow) or a Windows machine.
- **No Electron GUI click-through.** The page was rendered in Chromium with
  mock IPC, which can hide main-process faults. The 401 from the live API was
  reproduced only through the mock, not through a signed-in client.

## Verdict

The reported faults are fixed in the code and in renderer QA: the page no longer
gets stuck grey, a click always opens a panel with the local name, description,
icon and progress, and a failing souvenir image says so in plain words. Locked
rows, an empty game and a long description all behave. The remaining risk is the
packaged app itself, which was not built or clicked here.
