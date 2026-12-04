# Hydra More Integrations 4.4.2-mi.12

This corrective release fixes defects found in the `mi.11` release. It keeps the
same local-first library, plugin platform and free Save Sync design.

## Fixes

- Collections are now created, renamed and deleted without a Hydra account from
  every entry point: the library toolbar, the game context menu and the create
  collection dialog. The local collection service was already account-free; the
  remaining renderer sign-in gates have been removed.
- Selecting a Save Sync folder now creates its `Hydra Save Sync` child directory
  immediately and verifies that it is writable. Folder availability is based on
  the selected parent, so a new selection no longer shows "folder unavailable"
  before the first backup.
- Emulator and LaunchBox sessions now run the same after-exit Save Sync hook as
  native games. A game opted into automatic sync gets a snapshot when the
  emulator session ends if Ludusavi can identify its save data. `mi.13` adds
  the per-game save file/folder binding needed for the remaining custom,
  itch and emulator records.
- Installing a plugin update now stops the previous plugin host after the new
  package is committed. The next import launches the new code and uses the new
  manifest permissions instead of reusing the old process.
- Release CI now drives the actual portable executable, silently installed
  Windows build, AppImage payload and deb payload through the packaged runtime
  smoke test, in addition to the unpacked application directory.

## Verification

CI results and checksums are recorded in `docs/development/CHECKPOINTS.md` and on the GitHub
release after the tag workflows finish. Nothing in this file claims a check that
did not run for this tag.

## Known limitations

The limitations documented for `mi.11` still apply: Windows builds are unsigned,
Save Sync has no built-in encryption or direct OAuth/WebDAV/SMB client, trusted
remote plugin repositories and custom plugin HTML panels are not implemented,
and only Steam, Epic, itch.io, custom and LaunchBox are core shops. See
`mi.11.md` for the full list.
