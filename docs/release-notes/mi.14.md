# Hydra More Integrations 4.4.2-mi.14

This release makes Hydra's plugin platform installable from trusted remote
repositories without rebuilding Hydra.

## Trusted plugin repositories

- Add an HTTPS repository index in **Settings → Plugins** (HTTP is accepted only
  for loopback development servers). The same service validates the index for
  both the catalogue and the install button.
- Indexes are cached for two minutes. **Refresh** is explicit and
  user-triggered; there is no startup polling loop.
- A repository entry is refused unless the downloaded archive matches its
  SHA-256, the extracted package has a valid signature from a trusted Ed25519
  key, its manifest id/version/SDK/permissions match the index exactly, and the
  running Hydra version satisfies the declared compatibility bounds.
- Downgrades are refused. Updates install only after the user reviews and
  approves the exact permission set shown in the catalogue.
- A failed update restores the previous package automatically, including when
  writing the install registry fails after replacement. The previous version
  remains available through **Roll back**.
- **Remove** deletes the plugin, its rollback copy, its settings and its stored
  credentials, without touching games already imported into the library.
- Existing folder/archive installs, unsigned development packages, isolation,
  settings and credential storage are unchanged.

Publishers get a complete index template and signing steps in
`examples/plugins/repository`, with the protocol documented in
`docs/PLUGINS.md`.

## Verification

`docs/development/CHECKPOINTS.md` records the exact local checks, CI run ids and checksum
verification for this tag. Repository tests use a real loopback HTTP server and
real signed ZIP archives and prove index fetch/install, the permission gate, bad
hash rejection, incompatible versions, unsigned packages, update + rollback,
failed-update restoration and uninstall cleanup. No check is claimed before it
runs.

## Known limitations

Repository indexes are trusted by their HTTPS origin and the user's explicit
addition; index-level signing, revocation lists and safe mode remain future
work. The Plugins page was typechecked and built but not clicked through in a
GUI session. Windows builds remain unsigned. See `mi.13.md` and `mi.11.md` for
inherited Save Sync and provider limitations.
