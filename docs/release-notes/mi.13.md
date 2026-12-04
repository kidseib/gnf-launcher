# Hydra More Integrations 4.4.2-mi.13

This release closes the remaining Save Sync gap found in `mi.12` for custom,
itch, LaunchBox and emulator games.

## Fixes

- Catalogue games (Steam, Epic) continue to use their store id for Ludusavi
  manifest lookup. Custom, itch and LaunchBox records now use their display
  title instead of an internal UUID or external store id, so automatic save
  detection can find games Ludusavi knows by name.
- The game options Save Sync panel now offers separate **Choose save file**
  and **Choose save folder** actions plus **Use automatic detection**. The
  chosen path is checked for read/write access and stored under a stable
  `hydra:<shop>:<object id>` key, so duplicate titles and renames cannot share
  or lose a binding. Manual backups, automatic after-exit snapshots and
  restores all use the same resolved source.
- The local collection toolbar remains available on an empty, signed-out
  library, so a collection can be created before the first game is imported.
- Existing `mi.12` fixes remain: signed-out collection creation, prepared
  first-run sync folders, emulator after-exit sync, plugin host restart after
  updates and real-artifact runtime smoke tests in CI.

## Verification

`docs/development/CHECKPOINTS.md` records the exact CI run ids, checksum verification and
runtime smoke results for this tag. No check is claimed before it runs.

## Known limitations

Windows builds are unsigned. Save Sync has no built-in encryption or direct
OAuth/WebDAV/SMB client; it works with folders already mounted or synchronized
by the user's provider. Trusted remote plugin repositories, custom plugin HTML
panels and additional core shops remain documented future work. See
`mi.11.md` for the full inherited limitation list.

## Release integrity

The Windows and Linux jobs used to upload the same `builder-debug.yml`, which
made the Windows checksum file stale after the Linux upload. Release assets and
checksum files now include only the platform distributables and update metadata;
build diagnostics are no longer published.
