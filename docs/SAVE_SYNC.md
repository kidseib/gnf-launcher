# Free save synchronization

Save Sync is local-first and does not require a Hydra account, a subscription
or Hydra-hosted storage. It reuses the existing Ludusavi save engine, the Wine
prefix resolution and the game library records.

Open a game's **Options → Save Sync**. The same tab is available for every shop,
including itch.io and custom games.

## Setup

1. Choose a folder. Hydra creates `Hydra Save Sync/` inside it.
2. If automatic detection cannot find this game, choose its save file or folder.
3. Turn on **Sync this game**.
4. Use **Back up now** for the first snapshot.

## Finding the right saves

Steam and Epic games are looked up in Ludusavi by store id. Custom, itch and
LaunchBox records are looked up by display title, because their local ids are
not Ludusavi manifest keys. If the title is not in the manifest, or an emulator
stores saves somewhere unusual, use **Choose save file or folder** in the Save
Sync panel: **Choose save file** for a single `.srm`/`.sav`/memory-card file,
**Choose save folder** for a directory, or **Use automatic detection** to remove
the override. The path is checked for read/write access and stored under a
stable `hydra:<shop>:<object id>` key, so two games with the same title or a
renamed game keep separate bindings. All manual and automatic snapshots, plus
restores, use the same resolved source.

The selected folder can be:

- a local or external disk;
- a NAS/SMB share mounted by the operating system;
- a Google Drive, OneDrive, Dropbox or Syncthing folder managed by that
  provider's desktop client;
- a WebDAV mount.

Hydra deliberately uses the filesystem rather than storing provider passwords:
the provider's own client owns authorization, and Hydra never sees those
credentials. Direct WebDAV/SMB clients and LAN device pairing are not built in
yet; mount the share with the OS first.

## Layout and data

```text
<selected folder>/
└── Hydra Save Sync/
    └── <shop>/
        └── <encoded object id>/
            └── 2026-12-01T12-34-56-789Z/
                ├── metadata.json
                └── ...Ludusavi backup files...
```

`metadata.json` records the game, host, platform, source Wine prefix, file count,
total bytes and optional label. The source prefix is diagnostic: a restore maps
the backup onto the current machine's effective Wine prefix (or native path),
not onto a path from another computer. Backups are ordinary files, so any sync
client can replicate them. Avoid editing them by hand.

## Safety rules

- **No silent overwrite.** Restoring is always an explicit action.
- Before a restore, Hydra creates a `Before restore` snapshot. If that safety
  backup cannot be written, the restore stops.
- A game that is currently running cannot be backed up manually or restored.
  The automatic snapshot after a game exits is allowed because the process is
  already gone.
- Only the configured folder and validated backup ids are used; object ids are
  percent-encoded and cannot escape the sync folder.
- If Ludusavi finds no save files, the incomplete snapshot is removed and an
  error is returned; Hydra does not create empty restore points.
- Native Steam/Epic cloud saves are never modified. The panel warns when both
  systems could touch the same game; choose one.

## Automatic and offline behavior

When a game with Save Sync enabled exits, Hydra takes an `After playing`
snapshot in the background. Emulator and LaunchBox session close uses the same
hook, so emulated games are covered when Ludusavi resolves the title or a save
path was bound. A failure is logged and never interrupts playtime persistence.
Because the folder is an ordinary directory, an offline laptop
keeps writing locally and the sync client uploads when it reconnects. No queue
or background daemon is owned by Hydra.

Conflicts are intentionally manual: Hydra never picks a remote version by
timestamp. Compare the snapshot host and time in the panel and restore the one
you want. A safer restore is always available from the automatic pre-restore
snapshot.

## Cross-OS and emulators

The source Wine prefix is stored for diagnostics, while a restore uses the
current machine's effective prefix. A Windows game launched through Proton on
Linux can therefore restore a snapshot taken on Windows as long as Ludusavi
resolves the game's save locations on the current machine. Ludusavi's own
manifest supplies those locations, including emulator memory cards and per-game
emulator saves; the per-game save path override covers memory cards or folders
the manifest does not know.

## Not yet implemented

- Encryption at rest in the sync folder. Use an encrypted volume or an
  encrypted provider folder when that is required; Hydra does not claim the
  snapshots are encrypted.
- Direct Google Drive/OneDrive/Dropbox OAuth, WebDAV/SMB clients or LAN device
  pairing. The folder-backed design works with their desktop/mount clients.
- Independent conflict merge; restores are whole-snapshot and user-selected.

## Recovery

If a restore was wrong, open the same game's Save Sync tab and restore the
`Before restore` snapshot. If Hydra or the machine failed, install Hydra, point
Save Sync at the same folder and the snapshots are listed again; no account or
local database export is needed.
