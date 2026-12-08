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

### 2026-12-08 — sync to `1582ab849` (8 commits)

- Branch: `sync/upstream-20261208-1582ab849`, merge commit `309eb1dad`
  (`--no-ff`), fast-forwarded onto `development`. No force-push, no tag.
- Range: `76cefb4..1582ab849`.
- Included: the Steam Store-session rewrite (`27a4239a8`, `f5ed3f1df`,
  `1c4ec0bf5`, `f68281366`), torrent state restore (`20d84837e`) and two merge
  commits.
- Conflicts: **one**, `src/main/services/steam-integration/steam-sync-orchestrator.ts`.
  Semantic rather than mechanical: upstream replaced the store web API token
  with `SteamStoreSession`, while GNF's 1.0.4/1.0.5 sync reads Steam's local
  files when it has no session. Resolved by porting GNF's fallback onto the
  Store-session model first (`392b16ffd`, see `docs/development/HANDOFF.md`),
  so the merge only had to keep the ported file and take upstream's newer
  Family-failure and 401/403 handling from the same file.
- Verification (Fork CI on the merge commit): seams 22/22, both typechecks,
  **3,394 tests / 3,372 pass / 0 fail / 22 skipped**, format clean. `Upstream
watch` [47968794288](https://github.com/kidseib/gnf-launcher/actions/runs/47968794288)
  on `development` at `309eb1dad`: success (“development is up to date with
  upstream”).
- Follow-up on the same branch: `6851992c5` (one Community-session policy for
  both paths, a 429 fallback test, upstream's `SteamRateLimitedError` restored,
  and the web refusal kept when Steam's own files answer with nothing) is the
  newest verified head — Fork CI
  [48019279365](https://github.com/kidseib/gnf-launcher/actions/runs/48019279365),
  **3,420 tests / 3,398 pass / 0 fail / 22 skipped**.
- Second drift the same day: upstream moved to `d8eece5d0` (three souvenir-retry
  commits; `src/types/souvenir.types.ts` and the grouped-souvenir worker only).
  No conflicts and nothing under `src/main/services/steam-integration/` touched;
  merged as `476c47fef`. The daily watch had already merged and pushed it on
  `sync/upstream-20261208-d8eece5d0`, then failed only because the repository
  does not let Actions open pull requests — the step now reports that as a
  warning with a compare link instead of failing the run.
- **Not** verified here: Windows or Linux packaging and any runtime smoke test.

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
   When an upstream rewrite and a GNF behaviour disagree semantically (Steam's
   Store session vs GNF's local fallback, 2026-12-08), port the GNF behaviour
   onto the new upstream model on `development` first, with tests, then merge.
   Do not pick a side inside the merge commit.
6. Run in order: `yarn check:seams`, `yarn typecheck`, `yarn test`,
   `yarn format-check`, then a packaged smoke test on Windows and Linux.
7. Bump `package.json` on the GNF semantic line (`1.0.0-beta.6`, `1.0.0`,
   `1.1.0`, …). Hydra's upstream version is tracked separately in
   `branding.ts` and must never be reused as the product version.
8. Open the pull request against `development`; never merge upstream directly
   into `main`. Update this log with the range, conflicts and verification
   results. Never force-push `main` or `development`.
