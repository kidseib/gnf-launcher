# Upstream sync log and playbook

## Log

### 2026-11-30 — sync to `76cefb4` (v4.4.2)

- Branch: `chore/upstream-sync-4.4.2`, merge commit `--no-ff`.
- Range: `0efc3fa..76cefb4` (5 commits, 2 of them merge commits).
- Included: random browser User-Agent for hosters (`705e411`, `25f278a`, merge
  `d5755ff`), version bump `538d8d8`, release merge `76cefb4`.
- Files changed by upstream: `package.json`, `yarn.lock`,
  `src/main/helpers/browser-user-agent.ts` (new), download manager, HTTP
  downloader, hosters (filekeeper, fuckingfast, gofile, mediafire, pixeldrain,
  rootz).
- Conflicts: **none** (`ort` strategy merged cleanly; our `@itchio/butlerd`
  dependency, `build:win:portable` script and README section were preserved).
- Verification after the merge, in the Linux cloud workspace (Node 24, no
  display server, dependencies installed with `--ignore-scripts`):
  - `yarn check:seams` → 11/11 seams present (exit 0)
  - `yarn typecheck` (node + web) → exit 0
  - `yarn test` → **2943 tests, 2921 pass, 0 fail, 22 skipped**, 0 cancelled (377.9 s)
  - `yarn format-check` → clean
- **Not** verified here: `yarn build`/`build:unpack`, Windows or Linux packaging,
  and any runtime smoke test (no display, no vendor clients, no Windows host).
  Those remain gates before a release.

## Playbook

1. `git fetch upstream main` while on `development`.
2. `git log --oneline development..upstream/main` — classify: providers, cloud-save,
   IPC/preload, build, deps.
3. Branch `sync/upstream-YYYYMMDD` from `development` (the daily workflow does
   this automatically).
4. `git merge --no-ff upstream/main`.
5. Resolve conflicts only in the seam files listed in `docs/FORK.md`; never take
   "ours" or "theirs" wholesale in `src/preload/index.ts`, `constants.ts`,
   `package.json` or `electron-builder.yml`.
6. Run in order: `yarn check:seams`, `yarn typecheck`, `yarn test`,
   `yarn format-check`, then a packaged smoke test on Windows and Linux.
7. Bump `package.json` on the GNF semantic line (`1.0.0-beta.6`, `1.0.0`,
   `1.1.0`, …). Hydra's upstream version is tracked separately in
   `branding.ts` and must never be reused as the product version.
8. Open the pull request against `development`; never merge upstream directly
   into `main`. Update this log with the range, conflicts and verification
   results. Never force-push `main` or `development`.
