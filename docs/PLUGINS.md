# Hydra plugins

Hydra loads providers as installable packages. Installing, updating, disabling,
rolling back and removing a plugin never requires rebuilding or restarting Hydra.
The Plugins page is under **Settings → Plugins**.

The SDK version is **1**. A package declaring another SDK version is refused
rather than guessed at.

## Package layout

A package is a directory or a `.hydraplugin` ZIP archive:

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
  "sdkVersion": 1,
  "description": "Imports a catalogue.",
  "author": "Example",
  "homepage": "https://example.org",
  "entry": "index.js",
  "permissions": ["library:import:custom", "ui:settings-panel"],
  "providers": [
    {
      "id": "org.example.catalogue",
      "name": "Example catalogue",
      "shop": "custom"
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
  async enumerate() {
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

`enumerate()` receives no host object. It must return an array of objects with
a non-empty `objectId` and `title`; the remaining fields are optional:
`iconUrl`, `coverImageUrl`, `executablePath`, `installFolder`,
`installedSizeInBytes`, `installRecordId`, `updateAvailable`.

Imported games go through the same provider contract as built-in providers:
records are merged by `objectId`, previously removed records are **not**
resurrected, and returning a game absent from the result does not delete it.
Twenty thousand games and 60 seconds per enumerate are the limits; a timeout
stops the whole plugin process.

### Capabilities

| Call                                    | Permission                       | Notes                                                              |
| --------------------------------------- | -------------------------------- | ------------------------------------------------------------------ |
| `hydra.library.list()`                  | `library:read`                   | Returns the local library.                                         |
| `hydra.http.fetch(url, init)`           | `network:https:<exact-host>`     | HTTPS only, no credentials in URLs, 2 MiB response, 1 MiB request. |
| `hydra.credentials.get/set/delete(key)` | `credentials:own`                | Encrypted with the OS credential store, scoped to this plugin.     |
| `hydra.storage.get/set/delete(key)`     | none                             | 64 KiB values, scoped to this plugin.                              |
| `hydra.settings.get()`                  | none                             | Resolved values for the manifest's declared settings.              |
| `hydra.registerProvider(...)`           | matching `library:import:<shop>` | Registers a provider declared in the manifest.                     |
| `ui:settings-panel`                     | none                             | Enables the schema-driven settings form in Settings → Plugins.     |

Network permissions name one host, for example
`network:https:api.example.org`. Wildcards, schemes other than HTTPS and paths
are rejected. Only the listed hosts can be reached.

## Signing and trust

Signing covers the package digest: SHA-256 over every regular file except
`signature.json`, including each relative path and file length. Use the included
tool:

```bash
export HYDRA_PLUGIN_PRIVATE_KEY=/secure/path/plugin-private-key.pem
node scripts/sign-plugin.mjs path/to/plugin org.example.key
```

The tool writes `signature.json` and prints the public key. Put that public key
in the user's trusted-key file, keyed by the same `keyId`:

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

- A trusted, valid signature marks the plugin **verified**.
- A signature from an unknown key is treated as unsigned.
- A malformed or tampered signature is an error and the package is not
  installed.
- Unsigned packages can only be installed while **Allow unsigned plugins** is
  enabled. Keep that off except for development or packages you fully trust.

Private keys must never be committed or shipped in a package.

## Install, update and rollback

- The previous version is staged as a rollback copy before replacement.
- Installing an update stops the old plugin host after the package is committed;
  the next import starts the new code and re-reads the new manifest permissions.
- `Roll back` restores that copy and re-enables the plugin.
- `Remove` deletes plugin code and its rollback copy. It does not remove games
  already imported into the library.
- Disabling a plugin stops its host process; enabling allows it to start on
  the next import.
- A failed or incompatible SDK package leaves the installed version untouched.
- Installer staging directories left by a crash are cleaned at startup.

## Isolation and limitations

Plugins run outside the main process, with no app IPC, LevelDB handle or direct
network/filesystem API. Host callbacks are hidden in a bootstrap closure and
every value crossing the bridge is JSON text, so plugin code does not receive a
host object or host function. The context disables string code generation,
which blocks `Function`/`eval` escapes.

This is a strong cooperative boundary, **not an OS sandbox**. A hostile plugin
can still consume CPU/memory in its utility process or exploit a bug in the
context. Do not install untrusted code, and keep unsigned plugins off. There is
no permission prompt after install: the manifest is the grant, and the Plugins
page lists every requested permission.

Not yet implemented: trusted remote repositories and in-app discovery,
background/automatic provider sync, fully custom plugin-owned HTML panels,
native modules, timers, and plugin-owned download/install actions. Declared
settings use a schema-driven form, not arbitrary plugin HTML. The bundled itch
provider is still native; the plugin API is ready for the migration but the
native path remains the supported one in this release.

## Diagnostics

- The plugin card shows manifest/storage errors. A provider failure is shown
  as an import error toast because the provider runs on demand.
- Host logs appear in the Hydra main-process log prefixed with `[plugin:<id>]`.
- A provider that hangs is stopped after 60 seconds and reported as
  `plugin/enumerate-timeout`.
- `Loaded from folder` is intended for development; reinstall to update it.

## Example

See [`examples/plugins/catalogue-provider`](../examples/plugins/catalogue-provider)
for a complete unsigned development package.
