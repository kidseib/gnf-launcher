# Hydra More Integrations 4.4.2-mi.11

This checkpoint focuses on the local-first library, the first usable plugin
platform, and free save synchronization.

## Library management

- Fixed imported itch.io games being impossible to hide or conceal. Visibility
  is written to the local game record first and is available while signed out.
- Hide and conceal now work for every provider, including itch.io, custom and
  LaunchBox entries. Remote profile sync only runs for signed-in Steam/Epic
  records and is best effort; a failed request never discards the local change.
- Collections, favorites and pins are local-first. Collection names and
  membership survive signing out and Hydra restarts. A signed-in account's
  collections are mirrored into the local store when they load.
- Added collection listing, creation, rename and deletion without a Hydra
  account, plus account sync for signed-in official stores.
- Added a bulk actions menu for the games currently shown: hide, restore,
  add to favorites, and remove from library only. Removing never uninstalls or
  deletes game files.
- Collection ordering is written locally first. It now works while signed out,
  includes custom and imported records, and mirrors to the account only when a
  remote collection and a signed-in session are available.
- Provider resync now preserves local favorite, pin, conceal and collection
  membership instead of replacing them with a stale profile snapshot. Removed
  Steam/Epic records keep their tombstone until an explicit add-to-library.
  Older records that never stored a preference still adopt the remote value.

## Plugins

- New **Settings → Plugins** page: install a `.hydraplugin` package or a
  development folder, update by installing a newer version, enable/disable,
  roll back, remove, and see declared permissions and the active provider list.
- Versioned SDK (v1), reverse-DNS ids, exact manifest validation, closed
  permission vocabulary, archive/file limits and symlink rejection.
- Ed25519 package signatures against a trusted-key file; unsigned packages are
  blocked unless the user explicitly enables them.
- Each plugin runs in a separate Electron utility process. Plugin code sees only
  a JSON capability bridge; host functions are captured in a bootstrap closure
  and context string code generation is disabled.
- Providers installed by plugins import through the same provider contract as
  built-in sources, so merge, removed-record and playtime rules stay shared.
- Plugins can declare up to 24 non-secret settings. Hydra renders a typed form
  in Settings → Plugins and exposes the resolved values through
  `hydra.settings.get()`. Saving settings restarts that plugin's host on the
  next import so values are never stale.
- Added `docs/PLUGINS.md`, a complete example provider, and
  `scripts/sign-plugin.mjs`.

## itch.io setup

- Removed the manual Butler file picker. Hydra detects the itch app's installed
  Butler or downloads the official stable build from itch.io's Broth service,
  verifies the executable and records its SHA-256 for later integrity checks.
- API keys can be retained through the operating system credential vault and
  reused without retyping. The key never goes to the renderer after storage and
  is never written in plain text.
- Import errors now distinguish an unusable key, a failed Butler install and a
  general connection failure.

## Free save synchronization

- Added a per-game **Save Sync** tab to game options for every shop. It uses the
  existing Ludusavi engine and Wine prefix resolution, needs no Hydra account,
  and stores ordinary snapshots in a user-selected folder.
- A snapshot is taken after a game exits when the user opted that game in.
- Restores always create a `Before restore` safety snapshot first and are
  blocked while the game is running. Hydra never overwrites a save silently.
- Folder-backed storage works with Google Drive, OneDrive, Dropbox and Syncthing
  desktop folders, removable drives, and mounted NAS/SMB/WebDAV shares.
- Added `docs/SAVE_SYNC.md` with the layout, recovery steps and limitations.
- Hardened snapshot paths: empty, `.` and `..` object ids are rejected and the
  resolved game directory must stay below the selected sync folder.
- Paid Cloud Saves is no longer offered as a game-settings category. Free Save
  Sync is the cloud-save destination, and the emulation settings no longer show
  a subscription lock. Existing legacy save archives remain available to
  signed-in users so purchased data is not lost.

## Release verification

- Windows build `46589236986` and Linux build `46589237195` completed at tag
  `mi-v4.4.2-mi.11` (`3306e99ce`). Typecheck, unit tests, packaging and the
  packaged runtime smoke test passed on both.
- Published assets: NSIS installer, portable executable, AppImage and deb, with
  `SHA256SUMS-windows.txt` and `SHA256SUMS-linux.txt`.
- The downloaded assets were verified byte-for-byte against those checksum
  files. The AppImage `AppRun` and the deb payload were also inspected.
- The runtime smoke drives Home cards, Catalogue results and filters, game
  details, Settings, Big Picture, artwork resolution, download-source errors and
  the signed-out local library through the packaged application.

## Known limitations

- Fully custom plugin HTML panels, trusted remote repositories, background
  provider sync and plugin-owned downloads are not implemented in this release.
  Settings use a schema-driven form. Built-in itch.io import remains the
  supported path; the plugin SDK is ready for that migration.
- Save Sync does not encrypt snapshots itself and has no direct OAuth, WebDAV or
  SMB client; use an encrypted/mounted folder. Conflicts are resolved by an
  explicit user restore, not automatic merging.
- Only Steam, Epic, itch.io, custom and LaunchBox are core game shops in this
  upstream base. The other requested stores still need their own imports and
  have not been claimed as complete.
- Windows code signing is still absent. Builds are unsigned.
- No claim is made for a platform until its release workflow and packaged
  runtime smoke test pass for this tag. See the release page for assets and
  checksums.
