# Publish a GNF plugin repository

GNF reads a JSON index over HTTPS (HTTP is accepted only on loopback for
development). The same service fetches the index for the Plugins catalogue and
for installs, so an entry that the UI shows is exactly the entry an install
verifies.

`index.json` in this folder is a complete, schema-valid template. Replace the
example plugin and URLs before publishing. The live reference is
[kidseib/gnf-extensions](https://github.com/kidseib/gnf-extensions).

## 1. Build and sign the package

```bash
# From the GNF checkout
export GNF_PLUGIN_PRIVATE_KEY=/secure/path/plugin-private-key.pem
node scripts/sign-plugin.mjs path/to/your-plugin org.example.key

# The archive root must be the package root, not a wrapper directory.
cd path/to/your-plugin
zip -r ../org.example.plugin-1.0.0.gnfplugin .
cd ..
sha256sum org.example.plugin-1.0.0.gnfplugin
```

Keep `signature.json` inside the archive. GNF verifies the Ed25519 signature
over the package digest, then hashes the downloaded archive and compares it with
the index's `sha256`. Both checks must pass before anything is written to the
plugin store.

Users add your public key to `<userData>/plugins/trusted-keys.json` (the signing
script prints the exact entry), or through **Settings → Plugins → Trusted
publisher keys**. A repository can distribute packages, but it cannot grant
trust to its own signing key.

## 2. Write the index

Every entry requires:

| Field                                | Meaning                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `id`                                 | Manifest id: reverse-DNS under `org.` or `gg.`                                  |
| `name`, `version`, `sdkVersion`      | Manifest name/version and SDK version (`1` or `2`)                              |
| `permissions`                        | Exact manifest permissions; installation requires this exact set to be approved |
| `downloadUrl`                        | HTTPS package URL (loopback HTTP allowed for local tests)                       |
| `sha256`                             | Lowercase SHA-256 of the downloaded archive                                     |
| `minHydraVersion`, `maxHydraVersion` | Optional GNF compatibility bounds (not Hydra `4.x`)                             |
| `changelog`                          | Optional user-visible release note                                              |
| `description`, `author`, `homepage`  | Optional metadata                                                               |

The top level is `{ "schemaVersion": 1, "name": "...", "plugins": [...] }`.
Unknown fields, duplicate ids, credentials in URLs, non-HTTPS remote URLs,
non-`ed25519` signatures, unknown fields, and incompatible SDK versions are
rejected.

The package manifest must match the index entry's `id`, `version`,
`sdkVersion` and permissions. A package cannot add a permission that was not
shown and approved.

## 3. Serve and install

Serve the index and archives from a static HTTPS host. For local testing,
`http://127.0.0.1:8787/index.json` is accepted. In **Settings → Plugins**, add
the index URL, review the catalogue, choose **Install**, read the permission
list and tick the approval before the install starts.

GNF caches a successful index for two minutes. **Refresh** is explicit; there
is no startup poll loop. Removing a repository removes its catalogue but not
plugins already installed from it.

GNF ships with the signed GNF Extensions repository preconfigured, so end users
do not add it by hand. This guide is for publishing your own repository.

## Local end-to-end example

```bash
cd examples/plugins
python3 -m http.server 8787 --bind 127.0.0.1
```

Add `http://127.0.0.1:8787/repository/index.json`. The template's `sha256` and
`downloadUrl` are placeholders; install fails with an integrity error until you
replace them with a real signed archive and hash, which is the intended safe
default.
