# Hydra More Integrations 4.4.2-mi.15

This release hardens the trusted-repository plugin flow added in `mi.14`. It is
a follow-up to that release, not a replacement for it.

## Install exactly what you reviewed

- The catalogue now pins the exact plugin `version` and `sha256` shown in the
  review dialog. If the repository changes either value before installation
  starts, Hydra refuses with `plugin/repository-approval-stale` and installs
  nothing. Previously a fresh index fetch could install newer bytes than the
  permissions the user had just approved.
- The same rule applies to updates: review the version you are about to get,
  then install only that version.

## Trusted publisher keys in Settings

- **Settings → Plugins → Trusted publisher keys** lists the Ed25519 keys that
  may sign repository packages. Add a key by its key id and PEM public key, or
  remove one you no longer trust.
- Keys are validated before they are stored. RSA and other key types are
  rejected with `plugin/trusted-key-not-ed25519`; malformed input reports
  `plugin/trusted-key-invalid` or `plugin/trusted-key-id-invalid`.
- The key file is written atomically with owner-only permissions. Private keys
  are never accepted by this screen.
- Headless setups can still edit `<userData>/plugins/trusted-keys.json`
  directly, as documented in `docs/PLUGINS.md`.

## Publisher binding, revocation and safe mode

- A verified plugin records the publisher key that signed its current package.
  Updates signed by a different trusted key are refused with
  `plugin/publisher-mismatch`; a repository cannot silently take over an
  existing plugin id. Remove the plugin first to change publishers deliberately.
- Removing a trusted key now revokes it for installed packages: plugins whose
  current package was signed by that key are disabled and their host process is
  stopped. Their files, settings and saves stay on disk so re-trusting the key
  restores them.
- A plugin that repeatedly crashes, fails to start or times out during import is
  disabled automatically after three consecutive host failures. This is the
  safe-mode fallback; it becomes visible in Settings immediately.

## Rollback cannot lose a version

- Rolling a plugin back is now transactional. If the registry write fails after
  the packages have been swapped, Hydra restores the installed version **and**
  keeps the previous version available for a later retry. An interrupted
  rollback no longer consumes the only rollback copy.

## Library and itch.io fixes

- Hiding an itch.io, custom or LaunchBox game now uses the same `isConcealed`
  flag the rest of Hydra reads. Previously the context menu could write a
  different conceal flag, so the game came back after a restart or provider
  resync. Local-only games now expose one clear **Hide**/**Unhide** action
  instead of two overlapping conceal controls; official stores keep both.
- The hidden library view ignores category, source, platform and installed
  filters, so concealed local games are always recoverable.
- itch.io onboarding explains that no app password or manual install is needed,
  links directly to itch.io API keys, and reports actionable errors for stale
  keys, Butler setup failures and long imports.

## Free Save Sync cloud folders

- Save Sync detects folders already synchronized by Google Drive, OneDrive,
  Dropbox, iCloud Drive and Syncthing on Windows, macOS and Linux.
- **Use Google Drive**, **Use OneDrive** and similar one-click buttons select
  the existing folder; there is no subscription, Hydra account or OAuth setup
  required. Custom and removable folders still work as before.

## Verification

Local validation for this checkpoint is recorded in `docs/development/CHECKPOINTS.md`.
Repository, publisher, revocation and rollback behaviour is covered by real
loopback HTTP fixtures, real signed ZIP packages and injected registry-write
failures. The Plugins and Save Sync pages were typechecked and built; the new
controls were not clicked through in a GUI session in this workspace. Windows
builds remain unsigned.

## Known limitations

Repository indexes are still trusted by their HTTPS origin and explicit user
addition. Signed indexes and a full Discover/Diagnostics experience remain
future work. Save Sync uses locally synced cloud folders; direct OAuth backends
are not included in this release. See `mi.14.md` and `mi.11.md` for the
inherited plugin and provider limitations.
