# Runtime acceptance — 4.4.2 fork preview

Status: fixes implemented and verified at the build/type/service level, by a
strict Windows unit suite and by packaged runtime smoke checks on Windows. The
Linux packaged smoke check is the remaining gate for the final preview. Manual
Windows confirmation is still required before this foundation is called stable.

## Reported symptoms

| Surface             | Symptom                                                | Root cause                                                                                                                                                                   |
| ------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home → Hot Now      | Blank; no cards and no error                           | `MAIN_VITE_API_URL` was empty, so Axios received a relative `/catalogue/hot` URL. Home had no `catch`, so the rejection was only logged.                                     |
| Catalogue           | Skeleton placeholders forever; zero results and genres | The same empty API origin. `debouncedSearch` had no `catch/finally`, so `setIsLoading(false)` never ran. Filter loaders also had unhandled rejections.                       |
| Library artwork     | The Sims 4 detected, no artwork                        | Artwork is fetched through `/games/:shop/:objectId/assets`. With an empty origin the fetch failed, and `getGameAssets` rethrew instead of using cached assets.               |
| Add download source | “Failed to add download source. Please try again.”     | `POST /download-sources` failed for the same reason. The modal discarded the actual service/network reason.                                                                  |
| Surprise Me         | Worked                                                 | It does not use the Hydra API at all: `steam-250.ts` scrapes `https://steam250.com` directly. This is why one discovery feature worked while all API-backed surfaces failed. |

The fork release workflows passed `${{ vars.MAIN_VITE_API_URL }}` and
`${{ vars.MAIN_VITE_AUTH_URL }}`. The fork repository has no such Actions
variables, GitHub expands them to empty strings, and the build succeeded with an
empty API origin. Packaging success therefore did not imply a working runtime.

## Verified endpoint provenance

The values below were read from the published official Hydra 4.4.2 Linux
package (`hydralauncher_4.4.2_amd64.deb` → `resources/app.asar`), then probed
signed-out:

| Purpose         | Upstream variable                                                           | Verified value                              | Probe                                                                       |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------- |
| Hydra API       | `MAIN_VITE_API_URL`                                                         | `https://hydra-api-us-east-1.losbroxas.org` | `/catalogue/hot`, `/catalogue/search`, `/games/:shop/:id/assets` return 200 |
| Sign-in         | `MAIN_VITE_AUTH_URL`                                                        | `https://auth.hydra.losbroxas.org`          | 200, Hydra sign-in document                                                 |
| Checkout        | `MAIN_VITE_CHECKOUT_URL`                                                    | `https://checkout.hydralauncher.gg`         | 200, Hydra Cloud document                                                   |
| Optional bundle | `RENDERER_VITE_EXTERNAL_RESOURCES_URL` / `MAIN_VITE_EXTERNAL_RESOURCES_URL` | `https://assets.hydralauncher.gg`           | `bundle.js` returns 200                                                     |
| Nimbus          | `MAIN_VITE_NIMBUS_API_URL`                                                  | not consumed by 4.4.2 source                | no call site; left optional                                                 |
| Remote renderer | `MAIN_VITE_LAUNCHER_SUBDOMAIN`                                              | intentionally unset                         | the fork packages and loads its own renderer                                |

No private credentials, tokens or unofficial endpoints are used.

## Fixes

1. **Verified defaults with env override.** `src/shared/service-endpoints.ts`
   resolves each origin from the build variable, falling back to the verified
   public value when the variable is empty or malformed.
2. **One main-process configuration object.** `src/main/services/service-config.ts`
   is used by `HydraApi`, executable catalogue, auth window, checkout and IPC
   handlers, so no handler can drift back to `import.meta.env` directly.
3. **Build-time gate.** `scripts/validate-build-config.mjs` (`yarn validate:config`)
   fails on malformed or insecure production URLs and prints the values that
   will be baked into the package. It runs in every build script and release
   workflow.
4. **Workflow defaults.** Linux, Windows and portable-preview workflows now pass
   `vars.X || '<verified default>'` for API, auth, checkout and asset origins,
   so a fork without Actions variables still produces a functional build.
5. **Timeouts and useful errors.** Axios defaults to a 20 s timeout. Download
   source validation uses 30 s and surfaces the service’s structured reason
   (for example `download-source/source-unreachable`) or a specific timeout /
   unreachable message. The Settings dialog displays it.
6. **No infinite loading.** Catalogue catches failures, ends the skeleton state
   and offers “Try again”. Home shows an explicit unavailable state with the
   same retry control instead of a blank page. Filter metadata failures render
   empty sections rather than permanent skeletons.
7. **Artwork cache fallback.** A failed asset refresh now returns the last good
   cached artwork, preserving the offline library and reducing blank covers.
8. **Startup diagnostics.** `HydraApi.setupApi()` logs the resolved API, auth,
   checkout, assets and Nimbus values once, without credentials.
9. **CSP parity.** The renderer and Big Picture CSP include the resolved asset
   origin; the optional external bundle logs a warning instead of breaking the
   shell when it cannot load.

## Windows suite repair

The original Windows preview recorded 58 failing subtests out of 2,973. They
were not one defect. They fell into three groups, and each was handled without
weakening an assertion:

1. **Real Windows path defects.** 8.3 short temporary paths (`RUNNER~1`) were
   compared with their long forms, and archive entries used the wrong separator.
   Native boundaries now canonicalize the install/profile root before a
   containment check (`epic/windows-path.ts`, `managed-process-tracker.ts`),
   and archive entry names are normalized (`archive-entry.ts`).
2. **Invalid platform fixtures.** Tests assumed POSIX absolute paths, `/tmp`,
   Wine/Proton or macOS-only behaviour on Windows. Fixtures now use canonical
   `fs.realpath` temp roots, platform-aware path APIs and explicit skips only
   where the feature itself is Linux/macOS-only.
3. **Real Windows file-lifetime bug.** `sharp` could leave the notification
   icon source handle open on Windows, so test cleanup failed with `EBUSY`.
   `transcodeNotificationIcon` now decodes the source from memory, and cleanup
   retries while the scanner releases the file.

Final Windows result on commit `1afd13cc3` (run
[46557298786](https://github.com/kidseib/hydra-more-integrations/actions/runs/46557298786)):

```text
# tests 2980
# suites 457
# pass 2961
# fail 0
# cancelled 0
# skipped 19
```

The `Unit tests` step is now a hard gate: `continue-on-error` was removed, so a
Windows regression blocks packaging. The failing-to-final progression was 58
subtests → 3 → 0.

## Local evidence (this workspace)

- `yarn validate:config`: OK, all defaults printed.
- `yarn typecheck`: node + web exit 0 (re-run after the final Windows/Home
  changes).
- `electron-vite build`: exit 0; decoded production main bundle contains all
  four verified origins.
- `yarn check:services`: Hot Now, genres, tags, publishers, search, game assets
  and structured source-validation rejection all pass signed-out.
- `hydra-api.test.ts`: 14/14.
- `service-endpoints.test.ts` + `validate-build-config.test.mjs`: 8/8.
- Full Linux unit suite on the `.7` tree: 2,980 tests, 2,964 passed, 16 skipped,
  0 failed.
- Affected suites after the final Windows fixes: 17/17 passed (custom-path
  approval selection, RPCS3 save layout, notification icons).

## Packaged runtime evidence

`scripts/smoke-packaged-runtime.mjs` launches the packaged executable with a
fresh profile and drives it over CDP. It does not stop at window startup:

- Home must render at least one Hot Now card with a loaded image.
- The game-artwork IPC must return public icon and library-hero URLs.
- Catalogue must render results, a numeric total and populated filter controls.
- A catalogue result must open game details.
- Settings and Big Picture must render.
- An unreachable download-source URL must return the service-specific reason.
- The local library must load signed out, with no uncaught renderer exception.

Windows (`Hydra.exe`, run
[46552879668](https://github.com/kidseib/hydra-more-integrations/actions/runs/46552879668)):

```text
ok   Home renders catalogue cards — 12 card(s)
ok   Home is not showing the service error
ok   Home artwork loads — 460px https://shared.steamstatic.com/.../header.jpg
ok   Game artwork pipeline returns public images — icon + library hero
ok   Catalogue renders results — 30 result(s)
ok   Catalogue count is populated — 218,714 results
ok   Catalogue filters are populated — {"sections":5,"items":61}
ok   Game details render — Hydra
ok   Settings renders — 952 chars
ok   Big Picture renders
ok   Download-source validation reports the service reason —
     download-source/source-unreachable
ok   Local library loads while signed out — 0 game(s)
ok   No uncaught renderer exceptions
All 13 runtime smoke checks passed.
```

## Not yet verified locally

- Packaged Electron UI on this VM: it lacks the GTK/NSS/GLib runtime and a
  display server. The smoke runner is executed on the GitHub Linux runner
  (`xvfb-run`) and Windows runner instead.
- A successful import of a lawful, reachable download-source JSON needs a real
  source URL; the runner verifies the signed-out validation/error path and the
  service contract, not a third-party source's contents.
- Manual Windows run: required from the maintainer after downloading the new
  preview.

## Manual checklist after downloading

1. Fresh profile: Home shows Hot Now cards with artwork.
2. Catalogue: results, result count, genres, tags, developers and publishers
   load; filters change results.
3. Search and sort return results; no indefinite skeletons.
4. Open a game: details, hero/cover artwork and screenshots render.
5. Add your lawful download-source JSON URL: source card appears with a count.
6. Add an unreachable URL: a specific reason appears, not a generic failure.
7. Disconnect the network: Home/Catalogue show a retry state, not a blank page
   or endless skeleton; the local library still opens.
8. Settings and Big Picture open and render.
9. Steam/Epic/itch libraries, portable profile and existing data remain intact.

## Remaining blockers

- Linux packaged runtime smoke must pass on the final `.9` build before both
  platform assets are called verified (the `.7` Linux run exposed a Home
  timeout; `.9` adds Home metadata resilience and failure diagnostics).
- A signed Windows installer is not available (no certificate).
- Runtime smoke covers the signed-out discovery path, not vendor client
  integrations or real downloads.
- A _successful_ download-source import still needs a lawful public source URL;
  the automatic check covers the service error path and the local import code,
  not a third-party JSON payload.
