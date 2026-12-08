# Free save synchronization

Save Sync is local-first and does not require a Hydra account, a subscription
or Hydra-hosted storage. It reuses the existing Ludusavi save engine, the Wine
prefix resolution and the game library records.

## Where it lives

Open **Settings → Save sync**, directly beside **Extensions**. The page is the
single place for the feature:

- the master **Save Sync for this PC** switch;
- the current save location, its reachability, **Test this location**, and the
  folder picker;
- every game's per-game switch, using the same binding records that earlier
  versions wrote;
- the two-PC conflict rule and the optional signed GNF Sync extension state.

A game's **Options → Save sync** tab remains as a shortcut to that same state:
its switch, its snapshots, restore, the save-path override and the folder
status all read the same record. The Settings page does not copy the per-game
decision into a second store.

The engine is built into GNF. The signed `gg.gamesnotfound.sync` extension is
optional and uses the same configuration and binding records; installing it is
not required to use Save Sync.

If the optional extension was installed and later disabled or removed, GNF
keeps automatic snapshots paused and says so in Settings and the game panel.
That retirement guard exists so a second manager cannot silently take over and
overwrite a newer save. Reinstall and enable the extension, or explicitly choose
**Use built-in Save Sync** on that warning, to resume. The per-game choices and
snapshots are kept either way. A fresh profile that never installed the
extension uses the built-in engine directly.

## Setup

1. Choose a folder. GNF creates `Hydra Save Sync/` inside it.
2. GNF writes a small probe file in that destination, flushes it, reads it back
   byte for byte and removes it. A folder that fails the round trip is not
   saved as the sync location. **Test this location** repeats the check later;
   reconnecting a drive does not require choosing it again.
3. If automatic detection cannot find a game, open its Options → Save sync and
   choose its save file or folder.
4. Turn on **Save Sync for this PC**, then turn on the desired games on the
   Settings page or in their Options. Use **Back up now** for the first
   snapshot.

## Finding the right saves

Steam and Epic games are looked up in Ludusavi by store id. Custom, itch and
LaunchBox records are looked up by display title, because their local ids are
not Ludusavi manifest keys. If the title is not in the manifest, or an emulator
stores saves somewhere unusual, use **Choose save file or folder** in the game
panel: **Choose save file** for a single `.srm`/`.sav`/memory-card file,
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

## Atomic snapshots and previous copies

A snapshot is never written directly into its final directory. GNF creates a
hidden `.staging-...` directory inside the destination game folder, lets
Ludusavi fill it, flushes every staged file and its metadata, then publishes
the complete directory with one rename. A dropped Wi-Fi connection, a sleeping
NAS or a full disk therefore leaves no half-written snapshot. A failed staging
directory is discarded.

An existing snapshot id is never overwritten. A publish that would collide
fails and the previous snapshot stays untouched. Snapshots are not rotated or
deleted automatically, so the last known-good set and every earlier snapshot
remain available. A restore adds a **Before restore** safety snapshot rather
than replacing the old one. Deleting a snapshot is an explicit action, and GNF
refuses to delete a snapshot written by another PC.

## Safety rules

- **No silent overwrite.** Restoring is always an explicit action.
- **Newest snapshot wins by default.** GNF offers the newest non-safety
  snapshot from either PC as the current state. It does not delete or rewrite
  the other PC's snapshots. The pre-launch pull is a per-game opt-in; even then
  it restores the newest snapshot only when local saves have not changed since
  the last snapshot. Any local change leaves the choice to the user.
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

## Automatic, offline and failed-remote behavior

When an enabled game exits, GNF waits briefly for the process to release save
handles, then takes an `After playing` snapshot in the background. Emulator and
LaunchBox session close uses the same hook, so emulated games are covered when
Ludusavi resolves the title or a save path was bound. The local game save is
already on disk and is never delayed or rolled back by this work.

If the chosen folder cannot be reached, the game still saves locally. The
failed remote snapshot is recorded per game, the Settings page and the game
panel say plainly that the folder was not updated, and both offer **Retry**.
A failure never blocks play and is never presented as a lost save. The next
successful snapshot clears the warning. Because the folder is an ordinary
directory, an offline laptop keeps writing locally and the provider's client
uploads when it reconnects. No queue or background daemon is owned by GNF.

The master switch stops automatic snapshots, manual backup, restore and the
after-exit hook. It keeps every per-game choice and all snapshots; turning it
back on resumes with the same games selected. It does not change the optional
extension's own installed/enabled state, and enabling a game does not silently
re-enable an extension the user turned off. Hydra Cloud automatic sync is
paused per game while Save Sync owns that game, and official Hydra Cloud
actions remain available. When the master switch is off, Hydra Cloud automatic
sync can resume even if a retired extension remains configured; the Settings
page and game panel say exactly that because both the pause gate and the text
use the same decision. A disabled extension is optional when the built-in
engine is active, not a paused feature.

## Build switch

A release can be built with the feature present or absent. The default is
present; set `GNF_SAVE_SYNC=0` for a build that omits it:

```bash
# Git Bash / macOS / Linux
GNF_SAVE_SYNC=0 yarn build
```

```powershell
# PowerShell
$env:GNF_SAVE_SYNC='0'; yarn build
```

The constant is replaced at build time in the main, preload and renderer
bundles. With it off, a packaged app has:

- no **Settings → Save sync** rail entry or page;
- no **Save sync** category in any game's Options;
- no Save Sync IPC handlers;
- no pre-launch pull and no after-exit snapshot hook;
- no activation of the optional save-provider extension hook.

Known limitation: the preload object still exposes the Save Sync method names
in an omitted build. No IPC handler or hook is registered, so every call
rejects and no UI or automatic action can reach one. This is intentional
honesty about the bridge shape, not a claim that those methods work.

It is not a runtime preference: rebuilding with the switch on restores the
feature. Existing per-game records, snapshots and the selected folder are
untouched by an omitted build, so a later enabled build sees the same choices.
This lets a release ship without Save Sync without deleting anyone's data.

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

If a restore was wrong, open the same game's Save sync tab and restore the
`Before restore` snapshot. If Hydra or the machine failed, install Hydra, point
Save Sync at the same folder and the snapshots are listed again; no account or
local database export is needed. A snapshot made by another PC remains on disk
and is never removed by this PC.
