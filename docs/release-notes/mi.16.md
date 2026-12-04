# Hydra More Integrations 4.4.2-mi.16

This release closes the publisher-trust gaps found while validating `mi.15`
and adds visible cross-device Save Sync recovery.

## Publisher keys are public-only and canonical

- Pasting a private key into **Settings → Plugins → Trusted publisher keys** is
  now rejected with `plugin/trusted-key-is-private`. Previously Node's key
  parser accepted it by deriving the public half, which could leave private
  material in `trusted-keys.json`.
- Accepted Ed25519 keys are stored in one canonical SPKI PEM form, regardless
  of headers, comments or whitespace.

## Existing verified plugins are bound and revocable

- Verified plugins installed by `mi.14` had no recorded publisher. At startup,
  Hydra reads their package signature and writes the publisher key id into the
  registry before update checks or revocation run.
- If that key had already been removed, the plugin is disabled during the same
  migration.
- Every startup reconciles all verified installs against
  `trusted-keys.json`, including keys removed by editing that documented file
  directly. Importing a provider rechecks the binding too, so a running plugin
  cannot outlive its revocation.
- Enabling a verified plugin now checks that its publisher key is still
  trusted. A revoked plugin can no longer be toggled back on:
  `plugin/publisher-key-revoked`. A verified package with no recoverable binding
  reports `plugin/publisher-key-missing` and must be reinstalled.

## Save Sync notices newer snapshots from another PC

- Snapshots now carry a stable per-install id, not just the hostname. Two PCs
  with the same computer name are no longer mistaken for one, and renaming a PC
  does not hide its snapshots.
- When the selected cloud folder contains a newer snapshot from another
  installation, the game's Save Sync section shows **Newer snapshot from another
  PC** with the machine and time. Restore is still explicit; Hydra never
  overwrites newer saves silently.
- Snapshot identity is created atomically and cached after the first read, so
  two simultaneous first saves cannot disagree about this PC's id.
- Snapshots made before this release fall back to hostname comparison, so
  existing backups keep working.

## RecompLauncher library import

- **Settings → Integrations → RecompLauncher** detects RecompLauncher's own
  `library.json` on Windows, macOS, Linux and the Linux Flatpak data folder.
- **Import installed games** adds each game whose executable still exists to the
  Hydra library as a local entry. Hydra launches the existing executable
  directly; favourites, collections, artwork and playtime survive later imports
  because entries merge by a stable `recomplauncher-<id>` identity.
- Missing folders, games with no executable and executables outside the game
  folder are skipped instead of creating broken entries. RecompLauncher itself
  is never modified.
- Catalog browsing, installing new recomps and update management still happen
  in RecompLauncher; this release imports the installed library only.

## Verification

Local validation for this checkpoint is recorded in `docs/development/CHECKPOINTS.md`.
Trust migration, direct trusted-key removal, private-key rejection, revocation
re-enable refusal, machine-id persistence and legacy-hostname fallback are
covered by tests. The packaged runtime smoke harness now parses the catalogue
result count instead of rejecting any formatted number that contains a zero
(this false negative failed the `mi.15` tag build). The new banner was
typechecked and built; it was not clicked through in a GUI session in this
workspace. Windows builds remain unsigned.

## Known limitations

Direct Google Drive/OneDrive OAuth backends are not included; Hydra uses the
cloud client's own synchronized folder. RecompLauncher catalog browsing,
installing and updates remain in RecompLauncher; only its installed library can
be imported. The itch provider's move to the plugin SDK remains open work. See
`mi.15.md` and `mi.14.md` for the inherited plugin limitations.
