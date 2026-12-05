# START HERE — GNF Launcher Beta.7 handoff

Last updated: 2026-12-05. This file is the entry point for the local Freebuff
agent. Read it, then `AGENTS.md`, `docs/development/HANDOFF.md`,
`docs/development/ROADMAP.md` and `docs/development/CHECKPOINTS.md`.

The product is **GNF Launcher**, a maintained fork of Hydra. Beta.7 is complete
in source and validated with staging packages, but it is **not published**. Do
not create a GitHub release, move a tag, replace an existing asset, or publish
`main` until the owner approves the release.

## 1. Repositories and verified refs

| Repository     | URL                                       | Role                                      |
| -------------- | ----------------------------------------- | ----------------------------------------- |
| Launcher       | https://github.com/kidseib/gnf-launcher   | Product source, CI and signing workflow   |
| Extensions     | https://github.com/kidseib/gnf-extensions | Canonical plugin source, keys and indexes |
| Upstream Hydra | https://github.com/hydralauncher/hydra    | Read-only compatibility reference         |

Verified on 2026-12-05:

| Ref                                   | Commit                                     | Meaning                                     |
| ------------------------------------- | ------------------------------------------ | ------------------------------------------- |
| Launcher `development`                | `6b7b5953211474c6a6fdd399f7a6a4380dd31fde` | Consolidated, validated Beta.7 code         |
| Launcher `main`                       | `b9b1a193746a9a52288f98fd8e3002c8645ce946` | Stable Beta.6 promotion line; untouched     |
| Extensions `main`                     | `0e43fd078773bf65ed0b2faf0cccae8e7d53a727` | Canonical signed packages, keys and sources |
| Tag `archive/beta7-publisher-keyring` | `4865f430302e6a99f6beef9dfa12bc3cfe6c5756` | Archived pre-merge key-ring branch          |

The key-ring branch was merged into `development` with a no-fast-forward merge
commit; `development` contains its full history. The remote work branch was
deleted after the archive tag was pushed. `main` and all historical tags and
release assets were not changed.

A docs-only handoff commit follows the verified merge commit. Confirm the live
tip with `git ls-remote origin refs/heads/development`.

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

## 5. Permanent publisher key setup

**Do not generate the permanent key in an automated agent session and do not
paste the private key into chat, a repository, a log or a cloud document.** The
owner performs key generation and custody. The local agent may prepare the
public-key registration and the launcher ring change.

Use the full instructions in
`docs/development/BETA7_PUBLISHER_SIGNING.md`. The owner's generation command,
run outside the repository on a controlled machine, is:

```powershell
$keyId = "gg.gamesnotfound.extensions.2026"
$keyDir = Join-Path $env:USERPROFILE "GNF-Publisher-Key-$keyId"
New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
node -e 'const fs=require("fs");const crypto=require("crypto");const {privateKey,publicKey}=crypto.generateKeyPairSync("ed25519");fs.writeFileSync(process.argv[1],privateKey.export({type:"pkcs8",format:"pem"}));fs.writeFileSync(process.argv[2],publicKey.export({type:"spki",format:"pem"}));' "$keyDir\private.pem" "$keyDir\public.pem"
icacls "$keyDir\private.pem" /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
```

The required sequence is:

1. The owner generates an Ed25519 pair outside the repository with the
   documented PowerShell/Node command and writes the private key only to
   protected local or offline storage.
2. The owner backs up the private key to two encrypted offline locations and
   records the SHA-256 of each copy.
3. Commit only the public PEM to the extensions repository at exactly
   `keys/gg.gamesnotfound.extensions.2026.pem`.
4. Add the private PEM as the launcher repository secret
   `GNF_PLUGIN_PRIVATE_KEY` (Settings → Secrets and variables → Actions).
5. Update `src/main/branding.ts` so the ring contains the original key as
   `legacy` and the new key as the only `active` key. Keep both public PEMs.
6. Run `yarn typecheck:node` and the publisher/plugin tests before merging the
   ring change.
7. Dispatch the artifact-only signing workflow with the new key id.

Do not remove the old key. Existing signed packages and approved rollbacks must
continue verifying. Do not reuse an old key id for a new key.

## 6. Signing workflow

Workflow: `.github/workflows/package-provider.yml` (**Package and sign
provider**, workflow id `441580262`).

Exact dispatch inputs for GNF Sync:

```text
provider: sync-provider
publisher_key_id: gg.gamesnotfound.extensions.2026
extensions_ref: main
```

CLI:

```bash
gh workflow run package-provider.yml \
  --repo kidseib/gnf-launcher \
  --ref development \
  -f provider=sync-provider \
  -f publisher_key_id=gg.gamesnotfound.extensions.2026 \
  -f extensions_ref=main
```

Required GitHub configuration:

- Secret `GNF_PLUGIN_PRIVATE_KEY` in `kidseib/gnf-launcher`.
- Public key file `keys/gg.gamesnotfound.extensions.2026.pem` in
  `kidseib/gnf-extensions`.
- The new key id present as `active` in the launcher ring.
- The workflow must fail before signing when the secret, public key or key id is
  absent.

The workflow runs provider tests, verifies the secret against the registered
public key, signs, prints the archive SHA-256 and uploads only the signed
`.gnfplugin` plus `.sha256`. It never publishes an index or release.

After signing, add the package to `gnf-extensions/plugins/` and create a reviewed
index entry with the exact `id`, `version`, `sha256`, `permissions`,
`minHydraVersion`, `downloadUrl` and `publisherKeyId`. Publish the index only
after the signed package is installed and checked. Unsigned repository installs
remain disallowed.

## 7. Known blockers and issues

- **GNF Sync is not officially signed.** The original private key is
  unavailable and no rotation key has been generated. Signing is blocked on the
  owner. Test-signed packages are for local verification only.
- No interactive Windows manual run has been performed. CI built and exercised
  the portable package, but real Windows GUI acceptance is still required.
- No real two-PC Syncthing/cloud-client recovery has been run; the validated
  test used two isolated profiles on one shared folder.
- Windows binaries are unsigned.
- GOG interactive sign-in, refresh, native download/install and
  real-account enumeration are incomplete.
- RecompLauncher 1.0.3 source is newer than its signed 1.0.1 package; catalogue,
  provider launch and install/update jobs are not published.
- Some GNF surfaces still use explicit neutral colours rather than every theme
  token. Do not claim complete theme parity.
- Local environments without a display cannot perform Electron GUI
  click-through. The packaged smoke harness is not a substitute for the five
  manual checks below.

## 8. Latest test artifacts

Final consolidated source: `6b7b59532`. Builds:
[Linux](https://github.com/kidseib/gnf-launcher/actions/runs/47496205139),
[Windows](https://github.com/kidseib/gnf-launcher/actions/runs/47496207036).
Both runs succeeded; publish jobs were skipped.

| Platform             | Artifact                     | Link                                                                                | SHA-256                                                            |
| -------------------- | ---------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Linux AppImage       | `gnf-launcher-linux-x64`     | <https://github.com/kidseib/gnf-launcher/suites/128434237647/artifacts/15923334245> | `e41c9fe727d66efac4f93b6eddebd29dea8bfe7be20b20a5ce5a643bebfe8e61` |
| Linux DEB            | same artifact                | same                                                                                | `fb49311025444c322bd4a447daa63daf05467ef037ab5140387845371ddff4ec` |
| Linux RPM            | same artifact                | same                                                                                | `d7037bb60507b1fc94a32add1d23bba636a406614accf7b3e91e2fcee40e8c1d` |
| Windows portable EXE | `hydra-windows-x64-portable` | <https://github.com/kidseib/gnf-launcher/suites/128434242582/artifacts/15923167547> | `d0e1430793e94e96225f9d0cf533dbef689fa670a975ba55b254f99cc4a29f4b` |

The AppImage passed all 13 packaged-runtime checks locally with
`--disable-dev-shm-usage`; CI ran the AppImage, deb, rpm and Windows portable
smoke tests. Artifacts expire after a few days and require a signed-in GitHub
account. They are not a release. Full evidence is in
`docs/development/BETA7_TESTING.md`.

Do not distribute a test-signed GNF Sync package as an official package.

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

1. **Owner signing and release gate.** Register the owner key, update the key
   ring, sign `gg.gamesnotfound.sync`, install it and complete the five manual
   checks. Only then consider a Beta.7 release. Do not bypass signature checks.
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
