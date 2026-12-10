# START HERE — GNF Launcher Beta.7 handoff

Last updated: 2026-12-06 (local Windows candidate build verified). This file is the
entry point for the local Freebuff agent. Read it, then `AGENTS.md`, `docs/development/HANDOFF.md`,
`docs/development/ROADMAP.md` and `docs/development/CHECKPOINTS.md`.

**Historical handoff, dated 2026-12-06.** Beta.7 was never published. The
current release is **1.0.11**; **1.0.8 never shipped**. The refs below record
the Beta.7 candidate and are not release instructions.

The product is **GNF Launcher**, a maintained fork of Hydra. Do not create a
GitHub release, move a tag, replace an existing asset, or publish `main`
without the owner's approval.

## 1. Repositories and verified refs

| Repository     | URL                                       | Role                                      |
| -------------- | ----------------------------------------- | ----------------------------------------- |
| Launcher       | https://github.com/kidseib/gnf-launcher   | Product source, CI and signing workflow   |
| Extensions     | https://github.com/kidseib/gnf-extensions | Canonical plugin source, keys and indexes |
| Upstream Hydra | https://github.com/hydralauncher/hydra    | Read-only compatibility reference         |

Verified on 2026-12-06:

| Ref                                   | Commit                                       | Meaning                                              |
| ------------------------------------- | -------------------------------------------- | ---------------------------------------------------- |
| Launcher `development`                | `095409251` app source; CI proof `2d8d8c2b0` | Beta.7 code with hardened signing and local ASAR fix |
| Launcher `main`                       | `b9b1a193746a9a52288f98fd8e3002c8645ce946`   | Stable Beta.6 promotion line; untouched              |
| Extensions `main`                     | `483b796`                                    | Two staged updates; GOG archive; key ring            |
| Tag `archive/beta7-publisher-keyring` | `4865f430302e6a99f6beef9dfa12bc3cfe6c5756`   | Archived pre-merge key-ring branch                   |

The key-ring branch was merged into `development` with a no-fast-forward merge
commit; `development` contains its full history. The remote work branch was
deleted after the archive tag was pushed. `main` and all historical tags and
release assets were not changed.

The table records the verified candidate tip. Confirm the live tip with
`git ls-remote origin refs/heads/development`; do not treat this handoff as a
release instruction.

### External Beta.7 candidate additions

- Both GitHub repositories now carry consistent GNF/GamesNotFound topics,
  homepages and descriptions; the repositories were not recreated and old URLs
  remain redirects.
- The 2026-signed GNF Sync 1.0.0 and RecompLauncher 1.0.3 updates are staged in
  `gnf-extensions/index-beta.7.json`; the signed GOG 0.2.0 archive remains in
  `staging-beta7/` but is not indexed because bundled GOG 0.3.0 supersedes it.
  Nothing is active in the default `index.json`; activation is an owner-reviewed
  step.
- `scripts/portable-temp-cleanup.mjs` removes only launcher-bearing portable
  extraction directories created by a test run, fixing the repeated `%TEMP%`
  leak found after interrupted Windows smoke runs. Existing user/test copies are
  never deleted.
- The release gate remains the five manual checks in section 9. No GitHub
  release, tag or default-index update exists for Beta.7.

## 2. Current architecture

- Electron main/preload/renderer split with the existing Hydra contracts and
  GNF branding. Midnight is the approved default design.
- React renderer for Home, Library, Catalogue, Downloads, Extensions,
  Integrations, Sources, Settings, Big Picture and Save Sync.
- Plugin host with SDK 4 capability boundaries under
  `src/main/services/plugins`. Plugins are installed at runtime; the launcher
  is not rebuilt.
- Official publisher key ring in
  `src/main/services/plugins/plugin-publishers.ts`, embedded in
  `src/main/branding.ts`. It supports active, legacy and retired keys,
  forward-official migration, signature/index binding, rollback rebinding and
  explicit revocation.
- Save Sync engine under `src/main/services/save-sync` and the legacy
  Free Save Sync services. The optional SDK 4 provider is
  `gg.gamesnotfound.sync` in `gnf-extensions/source/sync-provider`.
- `hydra.saves` capability bridge for folder snapshots, pre-launch pull,
  post-exit backup, conflict handling, safety snapshots and restore.
- Hydra Services control plane gates official accounts, profiles, achievements,
  friends/chat/SSE, subscriptions and Cloud through one persisted preference.
- Bundled provider packages and staged provider sources for itch.io,
  RecompLauncher and GOG.
- GitHub Actions for fork CI, Windows/Linux builds, packaged smoke tests,
  artifact-only package signing and text integrity.

## 3. Completed functionality

- GNF identity, portable data handling, titlebar, navigation, Midnight tokens,
  custom CSS and theme editor preservation.
- Original Hydra profile, account, achievement, social, subscription and Cloud
  paths are preserved. Hydra Services remains optional.
- Per-game save ownership prevents GNF Sync and Hydra Cloud from managing the
  same game at once.
- GNF Sync install, enable, disable, providers activation, uninstall and
  reinstall preserve snapshots and settings. Installation does **not** enable
  synchronization.
- Legacy save-sync retirement is explicit; disabling/uninstalling GNF Sync does
  not silently resume the legacy manager.
- Real-file synchronization was exercised between two isolated profiles through
  one shared folder, including cross-profile restore, conflict refusal and
  safety snapshots.
- Publisher key-ring policy and signing workflow are complete and tested.
- Beta.7 staging builds are versioned `1.0.0-beta.7`; Beta.6 remains the
  published prerelease.

See `docs/development/ROADMAP.md` for the authoritative status categories.

## 4. Build from source

### Requirements

- Node.js **22.21.0** and Yarn **1.22.22** (`corepack enable`).
- Rust stable with Cargo for `hydra-native`.
- Git, Python 3, CMake/CTest and a C++ toolchain.
- Windows: Visual Studio 2022 C++ Build Tools.
- Linux: GCC/Clang and the Electron/CI libraries used by CI; `xvfb` and
  `libfuse2` are useful for packaged smoke tests.
- Network access for `yarn install` and for the package smoke tests.
- No signing credential is required to build or test unsigned local packages.

### Commands

```bash
git clone https://github.com/kidseib/gnf-launcher.git
cd gnf-launcher
git checkout development
git pull --ff-only
corepack enable
yarn install --frozen-lockfile

yarn typecheck          # node + web
yarn test               # full unit suite
yarn test:sync          # Save Sync and plugin-service focused suite
yarn format-check
yarn build              # out/main, out/preload, out/renderer
yarn build:linux        # AppImage, deb, rpm
yarn build:win:portable # portable EXE; run on Windows
```

`postinstall` builds the Rust native addon. Windows x64 and Linux x64 use the
prebuilt libtorrent bridge; other platforms build from source. `yarn
check:seams` verifies fork-specific registration points.

CI equivalents:

```bash
gh workflow run release-linux.yml --repo kidseib/gnf-launcher --ref development
gh workflow run windows-portable-preview.yml --repo kidseib/gnf-launcher --ref development
```

Both are artifact-only for a branch ref. Publishing only happens for an approved
semantic tag.

## 5. Permanent publisher key setup — configured 2026-12-05

The Beta.7 rotation key is active. The original key is retained as `legacy`, so
existing signed packages and approved rollbacks still verify.

| Item            | Value                                                              |
| --------------- | ------------------------------------------------------------------ |
| Active key id   | `gg.gamesnotfound.extensions.2026`                                 |
| Public key      | `MCowBQYDK2VwAyEAG+N+uNk2n89IR5Uk9TuYUgdtuekuyvLgmzMSwraf+yk=`     |
| SPKI SHA-256    | `c956bd04702b70dbcc5b46f028b26ab2c22563c5e1d969085b6c4f7c251c202c` |
| Public key file | `gnf-extensions` `keys/gg.gamesnotfound.extensions.2026.pem`       |
| Signing secret  | `GNF_PLUGIN_PRIVATE_KEY` in the `publisher-signing` environment    |
| Legacy key id   | `gg.gamesnotfound.extensions` (still embedded and seeded)          |

The private half was generated on the owner's PC outside both repositories with
an owner-only ACL. The removable copy is an AES-256 encrypted 7z archive; its
passphrase is DPAPI-protected under the primary key folder and must be recorded
in the owner's password manager. The plaintext removable copy was removed, a
restore was hash-verified, and listing the archive without the passphrase fails.
The key was never printed, committed, uploaded as an artifact or logged. The
generation commands below are retained for a future rotation; do not reuse the
2026 id.

```powershell
$keyId = "gg.gamesnotfound.extensions.2026"
$keyDir = Join-Path $env:USERPROFILE "GNF-Publisher-Key-$keyId"
New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
node -e 'const fs=require("fs");const crypto=require("crypto");const {privateKey,publicKey}=crypto.generateKeyPairSync("ed25519");fs.writeFileSync(process.argv[1],privateKey.export({type:"pkcs8",format:"pem"}));fs.writeFileSync(process.argv[2],publicKey.export({type:"spki",format:"pem"}));' "$keyDir\private.pem" "$keyDir\public.pem"
icacls "$keyDir\private.pem" /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
```

For a future rotation, the required sequence is:

1. Generate an Ed25519 pair outside the repository with the documented
   PowerShell/Node command and write the private key only to protected local or
   offline storage.
2. Back up the private key to an offline location you control and record the
   SHA-256 of each copy. The Beta.7 backup is an AES-256 encrypted archive on a
   removable NTFS drive; its passphrase is DPAPI-protected locally and should be
   stored in a password manager. Enable BitLocker as defense in depth.
3. Commit only the public PEM to the extensions repository at exactly
   `keys/<new-key-id>.pem`.
4. Add the private PEM as an environment secret `GNF_PLUGIN_PRIVATE_KEY` on
   the branch-restricted `publisher-signing` environment (Settings →
   Environments), never as a repository secret.
5. Update `src/main/branding.ts` so the ring contains the previous active key as
   `legacy` and the new key as the only `active` key. Keep every public PEM.
6. Run `yarn typecheck:node` and the publisher/plugin tests before merging the
   ring change.
7. Dispatch the artifact-only signing workflow with the new key id.

Never remove the old key. Existing signed packages and approved rollbacks must
continue verifying. Never reuse an old key id for a new key.

## 6. Signing workflow

Workflow: `.github/workflows/package-provider.yml` (**Package and sign
provider**, workflow id `441580262`).

Exact dispatch inputs for GNF Sync:

```text
provider: sync-provider
publisher_key_id: gg.gamesnotfound.extensions.2026
```

CLI:

```bash
gh workflow run package-provider.yml \
  --repo kidseib/gnf-launcher \
  --ref development \
  -f provider=sync-provider \
  -f publisher_key_id=gg.gamesnotfound.extensions.2026
```

Dispatch only from `development`. The `publisher-signing` environment has a
branch policy that rejects every other ref, and the workflow repeats that check
before reading the secret. Extensions source is always checked out from `main`
at the exact commit tested in the secret-free test job. The key secret is scoped
to that environment, not the whole repository. The source manifest must match
the approved provider id/version table in `scripts/provider-identities.mjs`.

Required GitHub configuration:

- Environment secret `GNF_PLUGIN_PRIVATE_KEY` on `publisher-signing` (not a
  repository-wide secret).
- Public key file `keys/gg.gamesnotfound.extensions.2026.pem` in
  `kidseib/gnf-extensions`.
- The new key id present as `active` in the launcher ring.
- Environment `publisher-signing` restricted to `development`.
- The workflow must fail before signing when the secret, public key or key id is
  absent.

All requirements are configured. Three default-key runs succeeded on 2026-12-05, followed by hardened run
`47580647641` for sync-provider; recomplauncher-provider and gog-provider were
signed by the prior successful runs. Each artifact verified against the
registered public key and its source.

The workflow runs provider tests, verifies the secret against the registered
public key, signs, prints the archive SHA-256 and uploads only the signed
`.gnfplugin` plus `.sha256`. It never publishes an index or release.

After signing, add the package to `gnf-extensions/plugins/` and create a reviewed
index entry with the exact `id`, `version`, `sha256`, `permissions`,
`minHydraVersion`, `downloadUrl` and `publisherKeyId`. Publish the index only
after the signed package is installed and checked. Unsigned repository installs
remain disallowed.

## 7. Known blockers and issues

- **Signed packages are staged, not active.** The official workflow produced
  GNF Sync 1.0.0 (`2d05eb3b…`), RecompLauncher 1.0.3 (`461c13f1…`) and GOG 0.2.0
  (`efc750f6…`) signed by `gg.gamesnotfound.extensions.2026`. The two installable
  upgrades live in `gnf-extensions/index-beta.7.json`; all three archives remain
  in `staging-beta7/`. GOG 0.2.0 is deliberately not indexed because the
  Beta.7 launcher bundles GOG 0.3.0. The default `index.json` is unchanged and
  no release was published.
- No interactive Windows manual run has been performed. CI built and exercised
  the portable package, but real Windows GUI acceptance is still required.
- No real two-PC Syncthing/cloud-client recovery has been run; the validated
  test used two isolated profiles on one shared folder.
- Windows binaries are unsigned.
- GOG interactive sign-in, refresh, native download/install and
  real-account enumeration are incomplete.
- RecompLauncher 1.0.3 is a staged update; GOG 0.2.0 is signed but archived
  because bundled GOG 0.3.0 is newer. Neither provider has a live-account
  install verified.
- Some GNF surfaces still use explicit neutral colours rather than every theme
  token. Do not claim complete theme parity.
- Local environments without a display cannot perform Electron GUI
  click-through. The packaged smoke harness is not a substitute for the five
  manual checks below.

## 8. Current candidate artifacts

The canonical manifest is
[`docs/development/BETA7_CANDIDATE.md`](docs/development/BETA7_CANDIDATE.md).
Windows source `development` `095409251`, built locally with
`electron-vite build` and `electron-builder --win portable`; candidate source
`095409251` and CI proof `2d8d8c2b0` were pushed and verified on
`origin/development`. Linux comes from CI
[47585545426](https://github.com/kidseib/gnf-launcher/actions/runs/47585545426)
at `720db4f8e`. Retained under `release-candidate/beta.7/` (git-ignored):

| Platform             | File                                         | SHA-256                                                            |
| -------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| Windows portable EXE | `gnf-launcher-1.0.0-beta.7-portable.exe`     | `e571fade4a87942804ca8f815522d210dfeaf94c8af2450dc8c1a349892a8e4c` |
| Linux AppImage       | `linux/gnf-launcher-1.0.0-beta.7.AppImage`   | `34ac3aad62635db4076a0393bfee03e4120b708e239fb2de274f4e61807c3ec9` |
| Linux DEB            | `linux/gnf-launcher_1.0.0-beta.7_amd64.deb`  | `e6f9e1c5930223db4a6c2eef71ce121d5133d31ba0b93912e13b966aacf0ca3f` |
| Linux RPM            | `linux/gnf-launcher-1.0.0-beta.7.x86_64.rpm` | `c8338985dc948ba5d36f4c5460dd048f239992f6a5af8d9b0f02eda76b5542f9` |

Windows packaged signed-provider lifecycle: **10/10** (Sync and RecompLauncher
verified with the 2026 key; no per-game sync enabled; disable and uninstall
preserved bundled providers; GOG 0.2.0 also verified with a temporary index
after removing bundled GOG in the disposable profile). The locally packaged
portable passed the same **10/10** run after a post-build ASAR integrity and
disposable-profile launch assertion. The Windows host has no Rust toolchain, so
the unchanged `hydra-native` binary was reused from the CI artifact; see the
[candidate manifest](docs/development/BETA7_CANDIDATE.md) for provenance. Linux
packages were checksummed and archive-tested but not executed on this Windows
host. Both checksum files verify from inside `release-candidate/beta.7/`. No
GitHub release, tag or default-index change exists. Do not distribute a
test-signed GNF Sync package as an official package.

## 9. Manual acceptance checks (maximum five)

Run these on the final signed Beta.7 candidate on Windows and Linux where
possible:

1. Launch the package, confirm Home/Catalogue render artwork and no service
   error, and confirm the About screen reports `1.0.0-beta.7`.
2. Confirm the Midnight theme, custom CSS, theme editor, official Hydra profile,
   achievements and social screens still work.
3. Install the signed GNF Sync package, confirm synchronization is off after
   install, then enable it for one game and verify a pre-launch pull and
   post-exit backup through a shared folder.
4. Toggle Hydra Services off and confirm official profile/Cloud actions are
   blocked; toggle it on and confirm they recover. Confirm GNF Sync and Hydra
   Cloud do not auto-sync the same game.
5. Uninstall and reinstall GNF Sync; confirm snapshots and global/per-game
   settings survive and the legacy manager never resumes silently.

## 10. Prioritized continuation plan

1. **Signed-index and release gate.** Review the staged
   `gnf-extensions/index-beta.7.json` entries, install the signed providers on
   the packaged candidate, and complete the five manual checks. Only then
   consider promoting the staged index and a Beta.7 release. Do not bypass
   signature checks.
2. **Release hardening.** Resolve any issues found by the manual checks, build
   from the final tag, verify every checksum and publish through the normal
   reviewed release path. Keep Beta.6 assets and `main` intact.
3. **Real transport coverage.** Validate Syncthing and cloud-client folders on
   two actual PCs, then add Rclone support on top of the working folder engine.
4. **Provider completion.** Finish native provider installation/updates, GOG
   detection/launch/install, and simplified itch.io setup without rebuilding the
   launcher.
5. **Discovery and design.** Build unified catalogue/search and continue
   Midnight UI refinement while preserving upstream Hydra compatibility,
   portable operation, existing themes and the independent plugin architecture.

Post-Beta.7 direction is native provider installation and updates, GOG
integration, simplified itch.io setup, Rclone support, unified catalogue/search
and continued Midnight refinement. Preserve original Hydra functionality,
optional Hydra Services, upstream compatibility, portable operation, existing
themes and the independent plugin architecture.
