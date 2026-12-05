# Agent handoff — 2026-12-04 maintenance

Read this before changing GNF. It records the maintenance consolidation, what
was preserved, and where Beta.7 should start.

## Repositories

| Repository | URL                                       | Default branch | Role                         |
| ---------- | ----------------------------------------- | -------------- | ---------------------------- |
| Launcher   | https://github.com/kidseib/gnf-launcher   | `development`  | Product source               |
| Extensions | https://github.com/kidseib/gnf-extensions | `main`         | Signed plugin index/packages |
| Upstream   | https://github.com/hydralauncher/hydra    | `main`         | Read-only Hydra upstream     |

The launcher repository was renamed from `hydra-more-integrations`. GitHub
redirects the old repository and release URLs. The old name is intentionally
not recreated.

## Current refs

| Ref                          | Commit                       | Meaning                                             |
| ---------------------------- | ---------------------------- | --------------------------------------------------- |
| `main`                       | `b9b1a1937`                  | Validated beta.6 source promoted without force      |
| `development`                | `235903e9c`                  | Beta.7 development (includes `877b01433`)           |
| `maintenance-2026-12-04` tag | points at this commit's HEAD | Non-release recovery checkpoint for the maintenance |
| `v1.0.0-beta.6` tag          | `011abed7a`                  | Published current prerelease                        |
| `v1.0.0-beta.3` tag          | `23fef0ad2`                  | Earlier published prerelease                        |
| `v1.0.0-beta.2` tag          | `427ae292e`                  | Earlier published prerelease                        |
| `v1.0.0-beta.1` tag          | `333dc8af6`                  | First GNF prerelease                                |
| Extensions `main`            | `23e2632`                    | Signed packages unchanged; docs corrected           |

`main` was fast-forwarded from the old `origin/main` (`e815168cd`) to the
validated beta.6/zip head `b9b1a1937`. No force-push was used. Only `main` and
`development` remain as launcher branches.

## Beta.7 start (2026-12-04)

Beta.7 is active on `development`; Beta.6 remains the current published
prerelease and `main` remains the promotion line. The first two pushed
increments are:

- `7527d30a5` — manifest-driven provider cards. The native itch.io and
  RecompLauncher settings files are deleted; every installed provider renders
  through the shared provider card. The signed itch 1.0.1 package keeps working
  through the declared `integration:itch` capability and the existing encrypted
  key, and the RecompLauncher 1.0.2 source reads `libraryPath` from its manifest
  setting. The integration-card header reflows without overlap and the Settings
  rail becomes a horizontal scroller at 900 px and below. Renderer QA at
  800/1024/1440/2560 px is in `docs/screenshots/beta7-integrations-*.png`.
- `c8bd72bb1` and `f8c6d8a0d` — Save Sync pre-launch pull and its hardening. A per-game opt-in restores a newer
  snapshot from another PC after the existing safety snapshot, runs before
  standard, classic and Recompilation launches, and is exposed in the Save Sync
  tab. The pull is skipped when local save files changed since the last snapshot,
  so the newer snapshot stays available for a reviewed restore. Enabling GNF
  Sync suppresses Hydra Cloud automatic sync through both the legacy and v2
  paths, including the open upload and Recompilation, while its folder is
  configured and available; if the folder disappears, Hydra resumes as the safe
  fallback. It creates a Recompilation post-exit snapshot, and safety snapshots
  are tagged so another PC never auto-pulls them. Manual Hydra Cloud actions
  remain. Steam/Epic client-side sync still needs the user's own attention and is
  called out in the UI.
- `877b01433` and `235903e9c` — final Beta.7 hardening. A selected save-sync
  folder is ready only when it is a directory, the `Hydra Save Sync` child is
  absent or a directory, and the folder is writable; a cloud client that leaves
  a read-only mount or a file in the child's name now falls back to Hydra Cloud
  instead of failing every GNF backup. A restore records its own completion as
  the local save state, so restored mtimes are not mistaken for unsnapshotted
  progress on the next pull-enabled launch. At 800 px the active Settings rail
  button scrolls itself into view, and the 800 px QA screenshot was refreshed.
  Focused Save Sync tests 13/13 pass; full suite 3099 tests / 3086 pass / 0
  fail / 13 skipped (the earlier 3145 count was produced by a wider fixture
  run and is superseded).

GNF Sync is **not yet an independently installable plugin**. The folder-backed
engine and UI remain in the launcher; extraction, a two-profile recovery run and
personal storage transports remain Beta.7 work. Do not describe M2 as complete.

Upstream was fetched during this start. The eight pending `upstream/main`
commits (`27a4239a8` Steam Store sync through `1582ab849` torrent resume) were
reviewed separately; they touch Steam Store/library sync and download resume,
not the GNF integration or Save Sync files. They are not merged in these
increments, so upstream mergeability is preserved for a dedicated sync.

M5 remains blocked on the official plugin signing key: no signed 1.0.2
RecompLauncher package or itch credential-declaring package was produced, and
verification was not bypassed. The Windows/Linux Beta.7 assets are not built or
published from this development state.

## Preserved unique work

These refs were archived by annotated tags before their branch names were
removed. The tags are on GitHub under `archive/*`:

| Archive tag                                      | Commit        | Unique work                                                                 |
| ------------------------------------------------ | ------------- | --------------------------------------------------------------------------- |
| `archive/gnf-beta.1`                             | `333dc8af6`   | Nine beta.1-only commits, including checksum/update fixes and UI glyph work |
| `archive/gnf-beta.2`                             | `427ae292e`   | Beta.2 branch head (also tagged `v1.0.0-beta.2`)                            |
| `archive/gnf-beta.3-head`                        | `b9b1a1937`   | Pre-maintenance beta.3/zip head (also promoted to main/development)         |
| `archive/diag-windows-tests`                     | `2e76a1168`   | Two diagnostic commits for Windows test annotations                         |
| `archive/upstream-sync-20261204`                 | `e9fbf3967`   | Latest upstream-sync merge line; not merged during maintenance              |
| `archive/codex-gnf-provider-ui`                  | `7dd0132bb`   | Merged Codex provider UI work                                               |
| `archive/codex-gnf-store-sdk`                    | `7aa97b955`   | Merged Codex store SDK work                                                 |
| `archive/chore-upstream-sync-4.4.2`              | `25915d9d4`   | Old upstream-sync branch head                                               |
| `archive/gnf-legacy-bridge`                      | `63d9b9c6b`   | Legacy bridge branch head                                                   |
| `archive/release-assets-itch-portable-preview-1` | `64520a7f3`   | Unique Linux portable preview asset commit                                  |
| `archive/recovery-provider`                      | `51e1afb18`   | Unique provider recovery fix                                                |
| `archive/recovery-final`                         | `795561c60`   | Recovery final reference                                                    |
| `archive/full-suite-followup`                    | `f3b09afdc`   | Full-suite follow-up head from a prunable worktree                          |
| `archive/recovery-base`                          | `a8a4bba7383` | Recovery-base worktree head                                                 |

The two old worktree registrations without a live directory were pruned. The
`/tmp/at427` worktree was removed after its only untracked content was verified
as reproducible `node_modules`. No stash existed in either repository.

In `gnf-extensions`, both older Codex branch heads were verified as ancestors of
`main`, then archived and removed. Their tags are
`archive/gnf-extensions-codex-provider` → `59070ed` and
`archive/gnf-extensions-codex-store-sdk` → `2681540`. Only `main` remains as an
extension branch.

A complete targeted recovery bundle is at
`exports/gnf-launcher-maintenance-2026-12-04.bundle`. It carries `main`,
`development`, the `maintenance-2026-12-04` checkpoint tag and all 14
`archive/*` tags with their annotated tag objects. `git bundle verify` reports
that it records complete history. `exports/gnf-launcher-refs-2026-12-04.txt`
records the exact branch, tag-object and commit IDs for auditing the bundle.
The extension repository is backed up in
`exports/gnf-extensions-main-2026-12-04.bundle`. The provider increment
bundle under `recovery/` remains recovery material. The complete bundle is
deliberately retained: the split alternative left six archive commits only on
GitHub. The canonical source of truth remains the remote refs.

## Release mapping

| Tag                | Release object          | Assets    | Notes                                                                                                                |
| ------------------ | ----------------------- | --------- | -------------------------------------------------------------------------------------------------------------------- |
| `v1.0.0-beta.6`    | Published prerelease    | 10        | **Current.** Windows setup/portable/blockmap/`beta.yml`/checksums; Linux AppImage/deb/rpm/`beta-linux.yml`/checksums |
| `v1.0.0-beta.5`    | No release object (404) | 0         | Intermediate tag; not a published version                                                                            |
| `v1.0.0-beta.4`    | No release object (404) | 0         | Intermediate tag; not a published version                                                                            |
| `v1.0.0-beta.3`    | Published prerelease    | 10        | Earlier published assets                                                                                             |
| `v1.0.0-beta.2`    | Published prerelease    | 10        | Earlier published assets                                                                                             |
| `v1.0.0-beta.1`    | Published prerelease    | 10        | First GNF release                                                                                                    |
| `mi-v4.4.2-mi.N`   | Published prereleases   | 5–10 each | Legacy migration line; preserve feeds and assets                                                                     |
| `v4.4.1-*preview*` | Published prereleases   | 0–2       | Legacy preview assets; preserve                                                                                      |

Release URLs redirect from the old repository name. Do not delete or rewrite a
tag, asset or manifest. Do not delete a referenced download.

## Workspace state

- Before maintenance: **2.0 GB** (about 1.7 GB launcher, 226 MB exports,
  3.7 MB root screenshots, 664 KB extensions).
- Validation peak: **4.7 GB** while the temporary clean clone and its
  dependencies existed; this was transient and is not part of the handoff.
- After cleanup: **1.5 GB** total. Launcher **741 MB** (source plus Git
  history), exports **739 MB** (the 513 MB complete recovery bundle, the 175 MB
  baseline bundle, source archive, CI logs and the extension bundle), extensions
  **768 KB**, root evidence/docs **3.7 MB**, recovery **292 KB**, helper `serve/`
  **64 KB**. `hydra/node_modules`, `hydra/out` and the validation clone are
  removed. The complete bundle restores every archived line locally instead of
  depending on GitHub retaining the archive tags.
- One active checkout per repository. The launcher is one worktree; the
  extensions repository is one checkout. The root `serve/` and `recovery/`
  directories are recovery inputs, not active checkouts.
- Temporary deploy keys used for the maintenance push were deleted after the
  final verified push. `.gnf-secrets/` is never read, committed or printed.

## Maintenance verification

M5 is **partial**, not complete: clean-clone dependency install and native
compile succeeded, but the Electron postinstall load check, packaged startup and
GUI flows cannot run on this runner without `libglib-2.0`/GTK.

- Current workspace: `yarn typecheck` exit 0, `yarn check:seams` 20/20,
  `yarn build` exit 0, `yarn format-check` clean, `git diff --check` clean.
- Clean clone of `a19d2ea95`: typecheck exit 0, seams 20/20, build exit 0,
  formatting clean, and targeted release/config tests **27/27 pass**.
- Clean-clone `yarn install --frozen-lockfile` linked dependencies and compiled
  the Rust addon. Its final postinstall check could not load Electron because
  this VM has no `libglib-2.0.so.0`/GUI libraries. That is an environment
  limitation, not a source failure; packaging/GUI were not re-run here.
- The last complete suite before maintenance was **3142 tests / 3126 pass / 0
  fail / 16 skipped**. The maintenance full-suite attempt exceeded the five-minute
  command cap with no failing assertion observed; it is not recorded as a pass.
- Upstream `1582ab849`: `git merge-tree` against `development` is **clean**;
  upstream is 8 commits beyond the merge base. No upstream merge was performed.
- New and old release URLs and assets return 200 through the rename; both
  `beta.yml` and `beta-linux.yml` use relative asset paths.
- Extensions: Node tests **11/11 pass**; all four signed packages verify against
  the publisher key and their index SHA-256. The signed package artifacts and
  versions were not changed.

## Next step

Start Beta.7 from `development`. Do not start from an old `gnf/1.0.0-beta.*`
branch. Before changing code:

1. Read this file, `ROADMAP.md` and `CHECKPOINTS.md`.
2. `git fetch --all --tags --prune`; confirm `main` is an ancestor of
   `development`.
3. Use `docs/UPSTREAM_SYNC.md` for the upstream merge. Open a
   `sync/upstream-YYYYMMDD` branch if the merge is not a clean fast-forward.
   Never merge upstream directly into `main`.
4. Run the checkpoint checks in `AGENTS.md`; update the roadmap and ledger.
5. Preserve the current release and redirects until a newer verified release
   exists.

## Open blockers

- No Electron display server or GUI libraries in this workspace: packaged GUI
  click-through, live store sign-in and live provider installs are not verified
  here. A clean-clone postinstall cannot run Electron's native-addon load check.
- GOG interactive sign-in/download/install, RecompLauncher catalogue/install,
  two-PC Save Sync and the optional GNF Sync plugin remain partial/planned.
- Windows builds are unsigned.
- The latest upstream-sync line is preserved by tag but not merged; Beta.7 must
  decide the upstream merge deliberately.
- Some GNF surfaces still contain literal colours; do not claim full theme parity.
