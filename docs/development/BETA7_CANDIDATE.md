# Beta.7 external candidate manifest

Status: **candidate only — not published, not tagged, no GitHub release.**

This is the single source of truth for the retained Beta.7 artifacts. The
release gate and the five manual checks remain in
[`1.0.0-beta.7.md`](../release-notes/1.0.0-beta.7.md).

## Sources

| Repository               | Ref                                                                             | Role                                        |
| ------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------- |
| `kidseib/gnf-launcher`   | `095409251`                                                                     | Beta.7 app source and local-build guard     |
| `kidseib/gnf-extensions` | `483b796`                                                                       | Two installable staged updates; GOG archive |
| Windows build            | Local `electron-vite build` + `electron-builder --win portable` at `095409251`  | Retained Windows portable                   |
| Linux build              | [47585545426](https://github.com/kidseib/gnf-launcher/actions/runs/47585545426) | CI production Linux builds at `720db4f8e`   |
| CI artifacts             | `15960492474` (Linux)                                                           | Authenticated GitHub artifact download      |

The Windows portable below is a local source build from `095409251`; it is the
exact tree that produced the retained executable and its guard. The Linux
entries remain from the CI run at `720db4f8e`; they were not rebuilt in this
pass. This host has no Rust or MSVC toolchain, so `hydra-native.node` and its
VC runtime DLLs were taken from the CI artifact after confirming that
`native/` had not changed between `720db4f8e` and `095409251`. The reused
Windows addon is pinned at SHA-256
`0d8fd10ea33789e4a1b9c03d2d2021dc0042875714baf21a080bdc9ace75fb46`, with the
VC runtime DLLs from the same artifact. All JavaScript, renderer, preload and
Electron packaging ran locally. A checkout without a Rust/MSVC toolchain must
provide that same native input; `build:native` is the only step that needs the
toolchain.

## Retained artifacts

Local directory: `release-candidate/beta.7/` (git-ignored; retain until the
owner releases or discards it).

| Platform             | File                                         | SHA-256                                                            |
| -------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| Windows x64 portable | `gnf-launcher-1.0.0-beta.7-portable.exe`     | `e571fade4a87942804ca8f815522d210dfeaf94c8af2450dc8c1a349892a8e4c` |
| Linux AppImage       | `linux/gnf-launcher-1.0.0-beta.7.AppImage`   | `34ac3aad62635db4076a0393bfee03e4120b708e239fb2de274f4e61807c3ec9` |
| Linux DEB            | `linux/gnf-launcher_1.0.0-beta.7_amd64.deb`  | `e6f9e1c5930223db4a6c2eef71ce121d5133d31ba0b93912e13b966aacf0ca3f` |
| Linux RPM            | `linux/gnf-launcher-1.0.0-beta.7.x86_64.rpm` | `c8338985dc948ba5d36f4c5460dd048f239992f6a5af8d9b0f02eda76b5542f9` |

Both checksum files verify from the candidate directory itself:

```bash
cd release-candidate/beta.7
sha256sum -c SHA256SUM.txt
sha256sum -c SHA256SUMS-linux.txt
```

## Local Windows build path

The retained Windows portable is `217,396,248` bytes. It was produced locally
from the `095409251` tree with `electron-vite build` and
`electron-builder --win portable --publish never`; the local host has no Rust
toolchain, so the unchanged native binary noted under Sources was reused. No
CI-built application or `app.asar` was reused. The installer build uses
`scripts/build-win.cjs`, which forwards every Yarn-supplied argument (including
`--publish never`) to electron-builder before running the guard.

The earlier local failure was a truncated ASAR, not a fuse or signing mismatch:
retained candidate and output trees were not excluded from `files`, making the
local `app.asar` about 1.2 GB, and electron-builder could exit before its ASAR
stream finished. `files` now excludes those trees and `afterPack` waits for the
archive, then verifies every packed-file integrity hash. The post-build
assertion verifies the embedded header hash and opens a renderer with a
disposable profile. `build:win:portable` passes `--portable`, so the guard
launches the actual portable wrapper rather than only `win-unpacked`;
`build:win` and `build:unpack` guard the unpacked executable. Each guard uses a
disposable profile and removes the extracted portable tree after the run.
Fuses, signing configuration and the CI workflow are unchanged.

## CI build-path evidence

- **Real CI run observed:** GitHub Actions `Build` run
  [`47596885418`](https://github.com/kidseib/gnf-launcher/actions/runs/47596885418)
  at `4d62c570a1f157aced7c94d13125f206525ab2e0` completed **success**. The
  public Actions API reports the `build (windows-2022)` job and its
  `Build Windows` step as successful. That workflow invokes `yarn build:win`
  (no extra argument), which reaches `scripts/build-win.cjs` after the
  unchanged native/build steps.
- **Exact wrapper arguments exercised locally:**
  `node scripts/build-win.cjs --publish never` on this checkout exited **0**.
  Its log records `[build-win] electron-builder --win --publish never`; the
  unpacked guard passed and a separate `--portable` guard passed on the
  produced portable. An invalid electron-builder argument exited the wrapper
  with code 1 and never reached the guard, so argument leakage and exit-code
  propagation are covered. No application or wrapper source edit was needed for
  this parity pass.
- **Unverified:** the `release-windows.yml` exact `yarn build:win --publish
never` workflow was not dispatched, and the host lacks Cargo/MSVC so the
  complete Yarn command (including `build:native`) could not run here. The
  GitHub run's raw log archive could not be read anonymously (`403`); its
  conclusion and step results are from the public Actions API. No CI run
  exercised the `--publish never` path; that path is proven locally through the
  wrapper stage only.

## Verification actually performed

- The local Windows build at `095409251` completed with `app.asar` at
  30,890 files and 300,096,876 bytes. Every embedded per-file ASAR integrity
  hash matched, and the post-build launch assertion opened a renderer with a
  disposable profile. A deliberately truncated copy of the archive made the
  assertion exit **1** with `app.asar is incomplete`, so the guard fails closed.
- The locally built Windows portable launched with a disposable profile and no
  ASAR integrity error. Staged repository:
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
  executed** on this Windows host. Their CI build jobs at `720db4f8e`
  completed; a Linux runtime pass is still required.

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
