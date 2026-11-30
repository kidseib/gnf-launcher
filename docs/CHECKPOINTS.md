# Checkpoints

Every checkpoint is a commit + tag that can be built and rolled back to. An entry
is only valid once its verification column is filled in honestly.

| Date       | Ref                         | Contents                                                                                                                                     | Verification                                                                                                                                                                                                               | Rollback                                                                            |
| ---------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 2026-11-30 | `main` @ `94179dc`          | Fork as inherited: itch preview + portable CI                                                                                                | Not verified in this workspace                                                                                                                                                                                             | `git reset --hard 94179dc` (local only)                                             |
| 2026-11-30 | `chore/upstream-sync-4.4.2` | Upstream 4.4.2 merged (hoster UA fixes) + fork identity, profile adoption, update policy, seam checker, fork CI/release workflows, plan docs | Merge exit 0, no conflicts · `check:seams` 11/11 · `typecheck` (node+web) exit 0 · `test` 2943/2921 pass, 0 fail, 22 skipped · `format-check` clean. **Packaging and runtime smoke not run** (no Windows host, no display) | Branch is disposable; revert the merge commit rather than resetting shared branches |

## Rollback rules

1. Never `reset --hard` a shared/published branch. Revert the merge instead.
2. A checkpoint without a recorded verification is not release-quality.
3. Rebuild artifacts from the checkpoint ref, never from a working tree.
4. Keep the last two release tags available for downgrade.
