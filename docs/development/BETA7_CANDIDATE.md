# Beta.7 external candidate manifest

Status: **candidate only — not published, not tagged, no GitHub release.**

This is the single source of truth for the retained Beta.7 artifacts. The
release gate and the five manual checks remain in
[`1.0.0-beta.7.md`](../release-notes/1.0.0-beta.7.md).

## Sources

| Repository               | Ref                                                                             | Role                                               |
| ------------------------ | ------------------------------------------------------------------------------- | -------------------------------------------------- |
| `kidseib/gnf-launcher`   | `720db4f8e` (docs tip may be newer)                                             | Launcher source, CI and signing workflow           |
| `kidseib/gnf-extensions` | `483b796`                                                                       | Two installable staged updates; GOG archive        |
| Build run                | [47585545426](https://github.com/kidseib/gnf-launcher/actions/runs/47585545426) | Production Windows and Linux builds at `720db4f8e` |
| CI artifacts             | `15959949240` (Windows), `15960492474` (Linux)                                  | Authenticated GitHub artifact downloads            |

The Windows and Linux candidates below are from that CI run, not from a local
`electron-builder` run. A local packaging attempt produced an ASAR integrity
mismatch and was discarded; do not upload or distribute it.

## Retained artifacts

Local directory: `release-candidate/beta.7/` (git-ignored; retain until the
owner releases or discards it).

| Platform             | File                                         | SHA-256                                                            |
| -------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| Windows x64 portable | `gnf-launcher-1.0.0-beta.7-portable.exe`     | `f0101838dc6d303470f3976187cb6882b5fa7131927c1709e11e76236c704911` |
| Linux AppImage       | `linux/gnf-launcher-1.0.0-beta.7.AppImage`   | `34ac3aad62635db4076a0393bfee03e4120b708e239fb2de274f4e61807c3ec9` |
| Linux DEB            | `linux/gnf-launcher_1.0.0-beta.7_amd64.deb`  | `e6f9e1c5930223db4a6c2eef71ce121d5133d31ba0b93912e13b966aacf0ca3f` |
| Linux RPM            | `linux/gnf-launcher-1.0.0-beta.7.x86_64.rpm` | `c8338985dc948ba5d36f4c5460dd048f239992f6a5af8d9b0f02eda76b5542f9` |

Verify from each checksum file's own directory:

```bash
cd release-candidate/beta.7 && sha256sum -c SHA256SUM.txt
cd linux && sha256sum -c ../SHA256SUMS-linux.txt
```

## Verification actually performed

- CI production builds completed for Windows and Linux at `720db4f8e`.
- Windows portable launched with a disposable profile. Staged repository:
  GNF Sync 1.0.0 and RecompLauncher 1.0.3 both installed with
  `trust=verified` and `publisherKeyId=gg.gamesnotfound.extensions.2026`.
  Installing Sync enabled no per-game synchronization; Sync could be disabled;
  uninstalling it left the bundled GOG, itch.io and RecompLauncher providers.
  With a temporary test index, GOG 0.2.0 also installed as verified and was
  removed after the bundled GOG copy was uninstalled in the disposable profile.
  Harness result: **10/10**; the production index still offers only the two
  installable updates.
- Extensions index/package tests: **28/28**, including every staged hash,
  publisher id, version and SDK contract.
- Portable extraction cleanup helper tests: **2/2**.
- The Linux AppImage, DEB and RPM were extracted and checksummed but **not
  executed** on this Windows host. Their CI build jobs completed; a Linux
  runtime pass is still required.

## Staged provider decision

`gnf-extensions/index-beta.7.json` lists only GNF Sync 1.0.0 and
RecompLauncher 1.0.3. GOG 0.2.0 remains in `staging-beta7/` with its signature
record, but is deliberately not indexed: the Beta.7 launcher bundles GOG 0.3.0,
so 0.2.0 would be a downgrade. Its package was verified in the portable with a
temporary test index after uninstalling bundled GOG in a disposable profile. No
live GOG, itch.io, Hydra account or two-PC transport run was performed.

## Owner gate

Do not promote the staged index, create a Beta.7 tag/release, replace assets or
publish `main` until the owner reviews the five manual checks. Beta.6 remains
the published prerelease.
