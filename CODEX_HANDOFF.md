# GNF provider and renderer checkpoint

- Launcher branch: `codex/gnf-provider-ui`. Latest tested source: `cdb0def9ceadc5827ab0498c691380aa3a19248e`.
- Freebuff base: `gnf/1.0.0-beta.2` at `1ef84a8264dc8d9ae992ea6364d135b71cc23858`. The `v1.0.0-beta.1` release and shared branches remain available for rollback.
- Extensions source: `kidseib/gnf-extensions`, branch `codex-gnf-provider-packages` at `59070edbd08e2ebe65d4d36c99c0352d42648979`.

## Implemented

- The app seeds both managed plugins for upgrades. The same IDs accept official signed updates. Disable and uninstall stop the plugin host and provider work, and a persisted uninstall marker prevents native fallback and reseeding. Installed games remain launchable through the library. The shared merge keeps stable game IDs and user metadata. The itch key and RecompLauncher data-folder choice follow the existing profile, with managed settings retained for reinstall.
- The app still owns the privileged Butler and RecompLauncher filesystem bridges, the native folder chooser, and the compatibility code for profiles where neither package has ever installed. The separate sandboxed packages own enumeration and registered actions. The itch package delegates install to the official app and advertises no uninstall action.
- GNF rail branding, shared palette, Home section styles and integration cards. The Extensions page has Browse and Installed views. Bulk TXT and multiline sources are inherited from Freebuff’s beta.2 branch.

## Verification

- `yarn validate:config` and `yarn check:seams` passed. 109 targeted tests passed on Node 24, covering signing, imports, publisher binding, plugin lifecycle, bulk sources and integration translations. This sandbox could not execute the checked-in 32-bit Linux 7-Zip binary, so the repository archive test used the `GNF_TEST_7ZIP_BINARY` override with an x64 helper. Targeted tests used `TS_NODE_TRANSPILE_ONLY=1`; Fork CI runs the full typechecks separately.
- [Browse](docs/screenshots/extensions-browse.png) and [Installed](docs/screenshots/extensions-installed.png) show the real Extensions renderer and styles with fixture IPC data. Chromium exercised keyboard switching and checked for horizontal overflow at 1024 px. The [Integrations fixture](docs/screenshots/integrations-disabled.png) exercised disabling and re-enabling both providers. Package signing and ZIP creation were exercised with an ephemeral key against a scratch trust store. The real packaging script rejected that key against the official public key.
- [Fork CI](https://github.com/kidseib/hydra-more-integrations/actions/runs/47257578050) and the [Windows portable workflow](https://github.com/kidseib/hydra-more-integrations/actions/runs/47257690484) were dispatched on the exact source commit. Fork CI passed the main and renderer typechecks. The Windows branch workflow produces a CI artifact and skips its tag-only release job. Local production build was blocked by incomplete dependencies after the available filesystem filled during lockfile installs.

## Resume

1. `corepack enable && yarn install --frozen-lockfile --ignore-scripts`, then `yarn typecheck && yarn test && yarn check:seams`. For actual packaging use a full `yarn install --frozen-lockfile`, then `yarn build` for the production bundle or `yarn build:win:portable` for the Windows portable build.
2. On a real profile, import RecompLauncher through the existing selected data folder and itch.io through its saved key and a fresh one-shot key. Exercise disable during import, uninstall, restart, reinstall and rollback. Check game IDs, artwork, favourites, collections, hidden state and playtime, and launch an already installed game with the plugin disabled. Smoke-test Hydra Cloud, torrents, achievements, Library and bulk sources. Live itch accounts, RecompLauncher installations and Hydra Cloud were unavailable on this host.
3. On the authorized signing machine, run `scripts/package-provider.sh` in the Extensions repo for each source directory. Publish archives and SHA-256 with the matching index entries only after compatibility checks. A RecompLauncher permission in the current live index can break older clients that validate all permissions when parsing. Stage it in an index for compatible clients or address older-client handling first. The official private key was unavailable here, so both package sources are staged and the live index is untouched.
4. Continue the UI refresh after live migration validation. This checkpoint covers shared chrome, Extensions and Integrations styling, with Library, Catalog, Downloads and Sources still using their existing page designs.
