# Runtime acceptance — 4.4.2 fork preview

Status: fixes implemented and locally verified at the build/type/service level.
Packaged runtime and Windows test verification are performed by the release
workflows and recorded on the release. Manual Windows confirmation is still
required before this foundation is called stable.

## Reported symptoms

| Surface | Symptom | Root cause |
| --- | --- | --- |
| Home → Hot Now | Blank; no cards and no error | `MAIN_VITE_API_URL` was empty, so Axios received a relative `/catalogue/hot` URL. Home had no `catch`, so the rejection was only logged. |
| Catalogue | Skeleton placeholders forever; zero results and genres | The same empty API origin. `debouncedSearch` had no `catch/finally`, so `setIsLoading(false)` never ran. Filter loaders also had unhandled rejections. |
| Library artwork | The Sims 4 detected, no artwork | Artwork is fetched through `/games/:shop/:objectId/assets`. With an empty origin the fetch failed, and `getGameAssets` rethrew instead of using cached assets. |
| Add download source | “Failed to add download source. Please try again.” | `POST /download-sources` failed for the same reason. The modal discarded the actual service/network reason. |
| Surprise Me | Worked | It does not use the Hydra API at all: `steam-250.ts` scrapes `https://steam250.com` directly. This is why one discovery feature worked while all API-backed surfaces failed. |

The fork release workflows passed `${{ vars.MAIN_VITE_API_URL }}` and
`${{ vars.MAIN_VITE_AUTH_URL }}`. The fork repository has no such Actions
variables, GitHub expands them to empty strings, and the build succeeded with an
empty API origin. Packaging success therefore did not imply a working runtime.

## Verified endpoint provenance

The values below were read from the published official Hydra 4.4.2 Linux
package (`hydralauncher_4.4.2_amd64.deb` → `resources/app.asar`), then probed
signed-out:

| Purpose | Upstream variable | Verified value | Probe |
| --- | --- | --- | --- |
| Hydra API | `MAIN_VITE_API_URL` | `https://hydra-api-us-east-1.losbroxas.org` | `/catalogue/hot`, `/catalogue/search`, `/games/:shop/:id/assets` return 200 |
| Sign-in | `MAIN_VITE_AUTH_URL` | `https://auth.hydra.losbroxas.org` | 200, Hydra sign-in document |
| Checkout | `MAIN_VITE_CHECKOUT_URL` | `https://checkout.hydralauncher.gg` | 200, Hydra Cloud document |
| Optional bundle | `RENDERER_VITE_EXTERNAL_RESOURCES_URL` / `MAIN_VITE_EXTERNAL_RESOURCES_URL` | `https://assets.hydralauncher.gg` | `bundle.js` returns 200 |
| Nimbus | `MAIN_VITE_NIMBUS_API_URL` | not consumed by 4.4.2 source | no call site; left optional |
| Remote renderer | `MAIN_VITE_LAUNCHER_SUBDOMAIN` | intentionally unset | the fork packages and loads its own renderer |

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

## Local evidence (this workspace)

- `yarn validate:config`: OK, all defaults printed.
- `yarn typecheck`: node + web exit 0.
- `electron-vite build`: exit 0; decoded production main bundle contains all
  four verified origins.
- `yarn check:services`: Hot Now, genres, tags, publishers, search, game assets
  and structured source-validation rejection all pass signed-out.
- `hydra-api.test.ts`: 14/14.
- `service-endpoints.test.ts` + `validate-build-config.test.mjs`: 8/8.
- Full unit suite: recorded in the release job output.

## Not yet verified locally

- Packaged Electron UI: this VM lacks the GTK/NSS/GLib runtime and a display
  server. `scripts/smoke-packaged-runtime.mjs` drives the built app over CDP on
  the GitHub Linux runner (`xvfb-run`) and Windows runner.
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

- Windows unit suite: exact failing cases are captured by the
  `windows-test-diagnostics` workflow artifact and are being triaged; the gate
  remains `continue-on-error` until the failures are fixed or proven invalid.
- A signed Windows installer is not available (no certificate).
- Runtime smoke covers the signed-out discovery path, not vendor client
  integrations or real downloads.
