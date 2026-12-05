# GNF plugins

GNF loads providers as installable packages. Installing, updating, disabling,
rolling back and removing a plugin never requires rebuilding or restarting GNF.
The package format is shared with the Hydra fork line; `.hydraplugin` archives
remain installable beside the GNF `.gnfplugin` extension.
Plugins can be installed from a folder, a `.gnfplugin` archive (or legacy
`.hydraplugin`), or a trusted remote repository. The Plugins page is under
**Settings → Plugins**.

The current SDK version is **3**; packages declaring SDK **1** or **2** remain
installable. A package declaring any other version is refused rather than
guessed at. SDK 2 adds provider-owned actions, an opt-in background refresh
interval and provider results that open a URL or point at a local executable.
SDK 3 adds scoped custom-library ownership, read-only owned catalogues and
persistent provider jobs. Those fields are absent from older packages, so
existing providers keep their current behaviour.

## Package layout

A package is a directory or a `.gnfplugin` ZIP archive (`.hydraplugin` is still
accepted):

```text
example-provider/
├── manifest.json
├── index.js
└── signature.json      # optional; present signatures must verify
```

A ZIP may contain the package at its root or inside exactly one top-level
folder. Symlinks, device files and archives over 64 MiB / 2,000 entries are
refused. Install from a folder while developing; production users should
install a signed package.

## Manifest

```json
{
  "schemaVersion": 1,
  "id": "org.example.itch-provider",
  "name": "Example itch provider",
  "version": "1.0.0",
  "sdkVersion": 3,
  "description": "Imports a catalogue and owns install actions.",
  "author": "Example",
  "homepage": "https://example.org",
  "entry": "index.js",
  "permissions": [
    "library:import:custom",
    "provider:launch:custom",
    "provider:install:custom",
    "provider:update:custom",
    "provider:uninstall:custom",
    "ui:settings-panel"
  ],
  "providers": [
    {
      "id": "org.example.catalogue",
      "name": "Example catalogue",
      "shop": "custom",
      "actions": ["launch", "install", "update", "uninstall"],
      "jobs": ["install", "update"],
      "supportsPause": true,
      "refreshIntervalMinutes": 360
    }
  ],
  "settings": [
    {
      "key": "region",
      "label": "Catalogue region",
      "type": "select",
      "options": [
        { "value": "eu", "label": "Europe" },
        { "value": "us", "label": "United States" }
      ]
    },
    {
      "key": "includeBeta",
      "label": "Include beta releases",
      "type": "boolean",
      "default": false
    }
  ]
}
```

- `id` is immutable, reverse-DNS (`org.` or `gg.`), and becomes the install
  folder name.
- Versions are `major.minor.patch` with an optional prerelease suffix.
  Downgrades are refused; use rollback instead.
- `entry` must be a relative `.js`/`.cjs` path inside the package.
- Every declared provider must also have the matching
  `library:import:<shop>` permission.
- Each action in `providers[].actions` requires
  `provider:<action>:<shop>`, and the action names are limited to `launch`,
  `install`, `update` and `uninstall`. SDK 1 providers cannot declare
  actions.
- `jobs` opts an install, update or uninstall action into a persistent
  installation job. Every job action must also appear in `actions`, and `jobs`
  requires SDK 3. Without `jobs`, the action runs as a short declarative call
  exactly as in SDK 2; an external result still opens the store's own installer.
- `supportsPause` allows pause/resume for install and update jobs. It has no
  effect on actions that are not jobs.
- `refreshIntervalMinutes` is optional, between 15 minutes and 7 days, and
  requires `background:refresh`. It is not a poll loop: Hydra checks on its own
  timer, starts the provider host only when the interval is due, and closes it
  when the check finishes. Without it, a provider runs only on demand.
- `settings` declares at most 24 non-secret controls (`text`, `boolean` or
  `select`) and requires `ui:settings-panel`. Settings are rendered as a form
  in Settings → Plugins and are available to the plugin through
  `hydra.settings.get()`. Use `hydra.credentials` for secrets.
- Unknown manifest keys are rejected.

## Runtime API

The entry file is evaluated once in a separate Electron utility process inside a
`vm` context. It is a plain script, not an ES module: do not use `import`,
`require`, `process`, the filesystem or the DOM. Only the `hydra` global is
available, plus JSON, standard JavaScript built-ins and `console`.

### Providers

```js
hydra.registerProvider({
  id: "org.example.catalogue",
  async enumerate({ mode }) {
    // mode is "library" for imports and "catalogue" for read-only browsing.
    const response = await hydra.http.fetch(
      "https://example.org/catalogue.json",
      { method: "GET" }
    );
    return response.games.map((game) => ({
      objectId: game.id,
      title: game.name,
      coverImageUrl: game.cover,
      installFolder: game.installDirectory || null,
      executablePath: game.executable || null,
    }));
  },
});
```

`enumerate()` receives `{ mode }`, where `mode` is `library` for an owned
import or `catalogue` for read-only discovery. It receives no host object. It
must return an array of objects with a non-empty `objectId` and `title`; the
remaining fields are optional:
`iconUrl`, `coverImageUrl`, `executablePath`, `installFolder`,
`installedSizeInBytes`, `installRecordId`, `updateAvailable`,
`legacyObjectId`. A provider that gained an SDK 3 scoped identity can set
`legacyObjectId` to its old local id; the next import updates that record in
place, moves it to the scoped key and keeps favourites, artwork, collections
and playtime. The provider manifest must declare the allowed namespace as
`legacyObjectIdPrefix` (SDK 3 custom providers only), so a package cannot
retarget another provider's records.

Imported games go through the same provider contract as built-in providers:
records are merged by `objectId`, previously removed records are **not**
resurrected, and returning a game absent from the result does not delete it.
Twenty thousand games and 60 seconds per enumerate are the limits; a timeout
stops the whole plugin process.

### Provider actions

SDK 2 providers can own the actions that used to live in native code. Hydra
validates every action result and never lets a plugin return an arbitrary process,
filesystem object or host handle:

```js
hydra.registerProvider({
  id: "org.example.itch",
  async launch(context) {
    // context: { objectId, executablePath, installFolder, ... }
    return { kind: "launch", executablePath: context.executablePath };
  },
  async install(context) {
    return {
      kind: "external",
      url: "itch://install?game_id=" + context.objectId,
    };
  },
  async uninstall() {
    return { kind: "none" };
  },
});
```

A result is one of:

- `{ kind: "launch", executablePath, arguments?, env? }` where the executable
  stays inside the game's `installFolder` and is validated again by the host.
- `{ kind: "external", url }` opening an `https:` page or a protocol the API
  documents for that store. Other protocols and credential-bearing URLs are
  refused.
- `{ kind: "installed", manifest }` completes an installation job. The
  manifest lists files relative to the chosen destination and can include
  `executablePath`, `installFolder`, `installedSizeInBytes` and `version`;
  both absolute paths must stay inside the destination. `version` is stored on
  the game so the provider can report `updateAvailable` later.
- `{ kind: "cancelled" }` completes a cancellation, `{ kind: "failed",
message }` reports a real failure, and `{ kind: "uninstalled" }`, `{ kind:
"message", message }` or `{ kind: "none" }` is a no-op.

### Installation jobs

A job action receives the same context plus `job.jobId`, `job.destination`,
`job.action` and `job.canPause`. Plugins never receive a filesystem handle, so
the host owns the transfer and the plugin declares what to fetch:

```js
async install(context) {
  const archive = await hydra.provider.jobs.download(context.job.jobId, {
    url: "https://github.com/owner/repo/releases/download/v1.2.3/game-linux.zip",
    path: "package.zip",
    sha256: "…64 hex characters when the source publishes one…",
    sizeBytes: 12345678,
  });

  const extracted = await hydra.provider.jobs.extract(context.job.jobId, {
    archivePath: archive.path,
    outputPath: ".",
  });

  return {
    kind: "installed",
    manifest: {
      files: extracted.files,
      installFolder: context.job.destination,
      executablePath: `${context.job.destination}/game`,
      installedSizeInBytes: extracted.totalBytes,
      version: "1.2.3",
    },
  };
}
```

`download()` checks every redirect hop against the plugin's
`network:https:<host>` permissions, enforces a 4 GiB cap, streams to a partial
file, verifies `sha256` and `sizeBytes` when supplied, reports real byte
progress, and aborts when the job is cancelled. `extract()` confines output to
the job destination, skips symlinks in the returned list, and returns
`files`, `executableCandidates` and `totalBytes`. Both calls are limited to
install and update jobs owned by the calling plugin. `hydra.platform` and
`hydra.arch` let one package select the correct release asset.

Jobs persist across restarts. A job that was running or paused when the
launcher stopped is shown as `interrupted` with its real destination and byte
progress, and is never silently resumed; Downloads offers Retry, which starts
the same action again in that destination. Disabling, updating, rolling back or
uninstalling the plugin interrupts its jobs the same way. Cancellation is
cooperative: Hydra marks the job `cancelling`, and the provider must return
`{ kind: "cancelled" }`; a provider that does not answer within 30 seconds is
stopped. Jobs appear in Downloads with pause/resume when enabled by the
manifest, destination, progress, speed, ETA, cancel, Retry and Dismiss.

`hydra.integrations.itch.library()` is available to a provider that declares
`integration:itch`; it returns the host's itch library snapshot for a plugin that
maps itch games without filesystem access. It is the bridge used by the bundled
itch provider and a later migration of other native imports.

### Capabilities

| Call                                            | Permission                       | Notes                                                              |
| ----------------------------------------------- | -------------------------------- | ------------------------------------------------------------------ |
| `hydra.library.list()`                          | `library:read`                   | Returns the local library.                                         |
| `hydra.http.fetch(url, init)`                   | `network:https:<exact-host>`     | HTTPS only, no credentials in URLs, 4 MiB response, 1 MiB request. |
| `hydra.credentials.get/set/delete(key)`         | `credentials:own`                | Encrypted with the OS credential store, scoped to this plugin.     |
| `hydra.provider.jobs.progress(jobId, progress)` | `jobs` on the provider           | Real byte progress for this provider's own job.                    |
| `hydra.provider.jobs.status(jobId)`             | `jobs` on the provider           | Returns `status`, `canPause` and the error for this job.           |
| `hydra.provider.jobs.download(jobId, request)`  | `jobs` + network permission      | Host-managed HTTPS download into the job destination.              |
| `hydra.provider.jobs.extract(jobId, request)`   | `jobs` on the provider           | Extracts a downloaded archive inside the job destination.          |
| `hydra.storage.get/set/delete(key)`             | none                             | 64 KiB values, scoped to this plugin.                              |
| `hydra.settings.get()`                          | none                             | Resolved values for the manifest's declared settings.              |
| `hydra.registerProvider(...)`                   | matching `library:import:<shop>` | Registers a provider declared in the manifest.                     |
| `hydra.integrations.itch.library()`             | `integration:itch`               | Returns the host's itch library snapshot for provider mapping.     |
| `ui:settings-panel`                             | none                             | Enables the schema-driven settings form in Settings → Plugins.     |

Network permissions name one host, for example
`network:https:api.example.org`. Wildcards, schemes other than HTTPS and paths
are rejected. Only the listed hosts can be reached. Download redirects are
checked hop by hop, so a GitHub release asset needs permissions for
`github.com` and its asset host (for example
`release-assets.githubusercontent.com`).

`hydra.platform` is `win32`, `darwin` or `linux`; `hydra.arch` is the Node
architecture such as `x64` or `arm64`.

## Signing and trust

Signing covers the package digest: SHA-256 over every regular file except
`signature.json`, including each relative path and file length. Use the included
tool:

```bash
export HYDRA_PLUGIN_PRIVATE_KEY=/secure/path/plugin-private-key.pem
node scripts/sign-plugin.mjs path/to/plugin org.example.key
```

The tool writes `signature.json` and prints the public key. In GNF, open
**Settings → Plugins → Trusted publisher keys**, enter the same `keyId` and
paste the PEM public key. The manual file below is an equivalent fallback for
headless setups:

```text
<userData>/plugins/trusted-keys.json
{
  "org.example.key": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"
}
```

`signature.json` looks like:

```json
{
  "algorithm": "ed25519",
  "keyId": "org.example.key",
  "signature": "<base64 Ed25519 signature over the raw digest bytes>"
}
```

- A trusted, valid signature marks the plugin **verified** and binds the
  plugin id to that publisher key. A later update signed by a different key is
  refused with `publisher-mismatch`; remove the plugin first to change
  publishers deliberately.
- A signature from an unknown key is treated as unsigned.
- A malformed or tampered signature is an error and the package is not
  installed.
- Private keys are rejected (`trusted-key-is-private`) and accepted public
  keys are stored in canonical SPKI PEM form.
- Removing a trusted key revokes it for installed packages. Verified plugins
  signed by that key are disabled (files, settings and saves are retained) so
  they cannot keep running with revoked authority. Enabling one again reports
  `publisher-key-revoked` until the key is trusted again.
- Verified plugins installed before publisher binding existed are migrated at
  startup by reading their package signature. A missing binding blocks
  re-enabling until the plugin is reinstalled.
- Unsigned packages can only be installed while **Allow unsigned plugins** is
  enabled. Keep that off except for development or packages you fully trust.

Private keys must never be committed or shipped in a package.

## Trusted repositories

A repository is an HTTPS JSON index. It lists packages so users can discover
and install them without rebuilding Hydra. HTTP is accepted only for
`localhost`, `127.0.0.1` and `::1` development servers; remote repositories and
downloads must use HTTPS. URLs containing credentials are rejected.

```json
{
  "schemaVersion": 1,
  "name": "Example plugin repository",
  "plugins": [
    {
      "id": "org.hydra.example-catalogue",
      "name": "Example catalogue",
      "version": "1.0.0",
      "sdkVersion": 1,
      "description": "Optional summary",
      "author": "Example",
      "homepage": "https://example.org",
      "permissions": ["library:import:custom", "ui:settings-panel"],
      "minHydraVersion": "1.0.0-beta.1",
      "downloadUrl": "https://example.org/plugins/example-1.0.0.gnfplugin",
      "sha256": "<64 lowercase hex characters>",
      "changelog": "Initial release"
    }
  ]
}
```

- One repository service fetches, validates, caches and installs for both the
  catalogue and the install button.
- Successful indexes are cached for two minutes. Refresh is explicit and
  user-triggered; there is no startup poll loop.
- A downloaded archive must match the entry's `sha256`, and the package inside
  must carry a valid signature from a trusted key. Unsigned repository
  packages are always refused, even when **Allow unsigned plugins** is on.
- `id`, `version`, `sdkVersion` and `permissions` in the package must match the
  index entry exactly. An install is refused if the current version is newer
  (downgrades require rollback), or if the running Hydra version falls outside
  `minHydraVersion`/`maxHydraVersion`.
- Before an install starts, the Plugins page shows the full permission list.
  Approval applies to that exact set. Nothing is downloaded or written until
  the user approves.
- Approval also pins the exact catalogue `version` and `sha256`. If the
  repository changes either before the install starts, Hydra refuses with
  `repository-approval-stale` instead of installing bytes the user did not
  review.
- A failure during index fetch, hash verification, signature verification,
  manifest comparison or installation leaves no half-installed plugin.
- Removing a repository removes its catalogue and index cache. Installed
  plugins stay installed.

GNF ships with a preconfigured, signed repository. It is added to a profile
once, on first start, and its publisher key is trusted once:

```text
https://raw.githubusercontent.com/kidseib/gnf-extensions/main/index.json
publisher key: gg.gamesnotfound.extensions
```

Removing the repository or the publisher key is remembered: a restart or an
update does not silently add them back. The published
[`gg.gamesnotfound.example-catalogue`](https://github.com/kidseib/gnf-extensions)
package is a complete signed example that installs, updates, disables and
removes without rebuilding GNF.

The stable `index.json` only lists packages that beta.1 clients can parse. The
officially signed itch.io `1.0.1`, RecompLauncher `1.0.1` and GOG `0.1.0`
providers are listed in
[`index-beta.2.json`](https://raw.githubusercontent.com/kidseib/gnf-extensions/main/index-beta.2.json)
with `minHydraVersion: 1.0.0-beta.2`; add it as a second repository while
beta.2 rolls out. Promoting those entries into the stable index waits until
beta.2 is the supported public build, because older launchers reject unknown
permissions and SDK 3 when they parse the whole index.

Compatibility bounds in the index are GNF versions. Because the product line
restarted at `1.0.0-beta.1`, an entry must not copy Hydra `4.x` bounds; set
`minHydraVersion` to `1.0.0-beta.1` or later, or omit the bounds.

See [`examples/plugins/repository`](../examples/plugins/repository) for a valid
index template and publishing steps.

## Install, update and rollback

- The previous version is staged as a rollback copy before replacement.
- Installing an update stops the old plugin host after the package is committed;
  the next import starts the new code and re-reads the new manifest permissions.
- `Roll back` restores that copy and re-enables the plugin.
- A failed replacement restores the previous package automatically, including
  when writing the install registry fails after the new package was moved into
  place.
- `Remove` deletes plugin code, its rollback copy, and the plugin's own
  `data/<id>.json` and `credentials/<id>.json`. It does not remove games
  already imported into the library.
- Disabling a plugin stops its host process; enabling allows it to start on
  the next import.
- A failed or incompatible SDK package leaves the installed version untouched.
- Installer staging directories left by a crash are cleaned at startup.
- Safe mode: three consecutive host failures (crash, start timeout or import
  timeout) disable the plugin automatically and stop its process. The card
  shows it disabled; re-enable it after installing a fixed version.

## Isolation and limitations

Plugins run outside the main process, with no app IPC, LevelDB handle or direct
network/filesystem API. Host callbacks are hidden in a bootstrap closure and
every value crossing the bridge is JSON text, so plugin code does not receive a
host object or host function. The context disables string code generation,
which blocks `Function`/`eval` escapes.

This is a strong cooperative boundary, **not an OS sandbox**. A hostile plugin
can still consume CPU/memory in its utility process or exploit a bug in the
context. Do not install untrusted code, and keep unsigned plugins off. Folder
and archive installs have no separate permission prompt: the manifest is the
grant, and the Plugins page lists every requested permission. Repository
installs additionally require explicit permission approval and a valid trusted
signature.

Not yet implemented: fully custom plugin-owned HTML panels, native modules and
arbitrary plugin timers. Declared settings use a schema-driven form, not
arbitrary plugin HTML. Signed repository indexes are not implemented; indexes
are trusted by their HTTPS origin and explicit addition. There is no online
revocation list: revocation is local by removing the key.

The launcher seeds the itch.io and RecompLauncher packages during migration.
An official signed update replaces a seed under the same ID; an explicit
uninstall stays removed across restarts. Disabling a managed package stops its
host, new imports and integration actions. Existing installed games continue
to launch from the regular library, and the managed packages retain their
credentials and settings for reinstallation. Itch.io uses its existing
encrypted key and the official Butler transport. RecompLauncher reads the same
user-selected data folder, and both providers reuse their existing game IDs.

RecompLauncher declares `integration:recomplauncher` for
`hydra.integrations.recomplauncher.library()`. The bridge returns installed game
records and a skipped count from the selected data folder. It grants no general
filesystem or process access. An enumeration may return a game array as before,
or `{ games, skipped }` to include entries skipped while discovering the source.

## Diagnostics

- The plugin card shows manifest/storage errors. A repository card shows its
  last fetch error, URL and catalogue state. A provider failure is shown as an
  import error toast because the provider runs on demand.
- Repository errors are deliberately specific: `repository-integrity-mismatch`,
  `repository-signature-required`, `repository-incompatible-hydra`,
  `repository-permissions-not-approved`, `repository-manifest-mismatch`,
  `repository-approval-stale`, `repository-https-required`,
  `repository-unreachable` and `repository-fetch-failed` identify the failed
  gate. Trusted-key import reports `trusted-key-id-invalid`,
  `trusted-key-invalid`, `trusted-key-is-private` or
  `trusted-key-not-ed25519`. Publisher changes report `publisher-mismatch`;
  enabling a revoked package reports `publisher-key-revoked`.
- Host logs appear in the Hydra main-process log prefixed with `[plugin:<id>]`.
- A provider that hangs is stopped after 60 seconds and reported as
  `plugin/enumerate-timeout`.
- `Loaded from folder` is intended for development; reinstall to update it.

## Example

See [`examples/plugins/catalogue-provider`](../examples/plugins/catalogue-provider)
for a complete unsigned development package.

The bundled itch provider is seeded with **bundled** trust by the app
distribution; it is not evidence for the external signed-plugin gate. Tests in
`plugin-service.test.ts` cover unsigned archive install, signed repository
install, update rollback, publisher seeding and repository seeding. The live
GNF Extensions package is additionally verified against its published SHA-256
and Ed25519 signature before release.

## SDK 3 owned catalogues

A custom provider can declare `catalogue: true`. The same package and provider
pipeline serves installed imports (`mode: "library"`) and read-only discovery
(`mode: "catalogue"`) without a second provider identity. Use stable local IDs.
The launcher scopes SDK 3 custom library IDs to the package and provider, and
passes the local ID back to provider actions.

With `credentials:own`, a provider can declare
`credential: { key, label, help? }`. Integrations offers a masked session field and
an opt-in encrypted save after a successful operation. The renderer receives no
stored secret. `hydra.credentials.get(key)` reads the operation credential first,
then the vault. An SDK 3 provider can call
`hydra.provider.reportProgress({ phase, processed, total })`, where `phase` is
`enumerating` or `metadata` and `total` may be null. Report counts that have
actually been processed. Cancellation terminates the active provider host and
aborts its requests. Browsing does not create or edit library entries.

The current launcher accepts SDK 1, 2 and 3. Stage SDK 3 packages in a separate
compatible index until released older clients can tolerate unfamiliar entries.

## Integration cards

Settings → Integrations renders one shared card for each provider declared by an
installed plugin. The card is generated from the manifest: provider name, shop,
declared actions, credential field and settings summary. A provider cannot add a
native settings panel to the launcher; provider-specific controls stay in
Settings → Plugins, where the manifest settings form is rendered.

The signed itch.io 1.0.1 package predates a manifest credential field but
declares `integration:itch`. The host exposes the existing `itch-api-key` vault
entry through that capability, so the shared card can import and remember a key
without a new signed package. The unpublished RecompLauncher 1.0.2 source adds
`integration:recomplauncher` and a `libraryPath` text setting; the signed 1.0.1
package keeps native auto-detection as its fallback until a signed 1.0.2 package
is published.
