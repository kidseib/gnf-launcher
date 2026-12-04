# Store integrations

This page records what GNF can verify from each store or launcher, and what
stays native because no supported interface exists. A missing interface is
documented here instead of being replaced by a mock provider.

## itch.io

The bundled `org.hydra.itch` plugin (source in
`resources/plugins/itch-provider`) owns the provider mapping and actions.
GNF seeds it once and reuses the existing encrypted `itch-api-key`
credential. The native itch path is the fallback only when the package is
removed or cannot start; a package that is installed but disabled stops the
integration, and Play/install report `plugin/provider-disabled` instead of
silently using the native path.

- **Library import**: the provider host exposes the host's itch library
  snapshot through `integration:itch`; the plugin maps it to GNF records.
- **Credentials**: stored in the operating-system credential store, scoped to
  the plugin. The old encrypted key is migrated once and never read again.
- **Launch**: installed games are validated against the install folder; an
  uninstalled game opens the itch app's install flow.
- **Install**: the itch app remains the owner of downloading and placing
  files. The plugin action returns the store URL that starts that flow; GNF
  does not download game files itself.
- **Uninstall**: not advertised yet. Butler's uninstall needs the installed
  itch app's live cave database, while GNF's provider session deliberately
  uses a temporary database so it cannot alter that state. The manifest asks
  only for the actions it can actually perform; removing the game stays in
  the itch app until a safe provider-owned transaction exists.
- **Preserved data**: the provider importer merges by the stable object id, so
  artwork, favourites, hidden games, collections and playtime survive import,
  plugin removal and a native fallback.

## RecompLauncher

Investigated in this release:

- Its installed library is a readable `library.json` under the Tauri data
  directory, Flatpak data directory or `RECOMPLAUNCHER_LIBRARY_PATH`. GNF's
  importer supports all three.
- Catalog lookup, release selection, download, verification and unpack live in
  RecompLauncher's internal Tauri modules. RecompLauncher does not publish an
  external catalog/install/update API that another launcher can call.
- RecompLauncher plugins are its own `.rlplugin` packages. They are not GNF
  plugins and do not provide a cross-launcher catalog or install contract.

There is therefore no supported way to make GNF own RecompLauncher's catalog,
download or update transaction without reimplementing an undocumented private
protocol. The shipped importer stays read-only: it imports installed games that
already have a launchable executable, preserves Windows, Linux, Flatpak and
portable paths, and never fabricates a catalogue entry. If RecompLauncher
publishes an integration API, it can be implemented as a GNF provider plugin
without changing the existing importer.

A portable or custom RecompLauncher data folder can now be selected in
Settings → Integrations. The choice is persisted, checked on every refresh and
can be cleared back to automatic detection. `RECOMPLAUNCHER_LIBRARY_PATH` still
wins for environment-managed portable installs. A selected folder that later
stops containing `library.json` is reported as not detected rather than trusted
forever; the UI offers the folder picker again.

## Other stores

GOG, Amazon, EA, Ubisoft, Battle.net and Xbox/Game Pass are not implemented
in this release. A store is only added when it has a documented interface that
GNF may use within its licence. Until then, no placeholder provider is
registered.

## Free Save Sync

Free Save Sync never requires a subscription or a GNF-hosted account. It uses
a folder that the player already syncs (Google Drive, OneDrive, Dropbox, iCloud
Drive, Syncthing, a mounted share or a removable drive), detects likely
folders, and stores ordinary Ludusavi backups there.

- A second PC selects the same folder. It can review and restore a newer
  snapshot from another machine; restoring always keeps a safety backup.
- Automatic snapshots run after a game exits when enabled for that game.
- Backups and restores are blocked while the game is running.
- No cloud-provider sign-in is required and no save is uploaded to a GNF
  server.

Direct Google Drive/OneDrive/Dropbox OAuth or provider APIs would remove the
desktop sync client requirement, but each needs a registered application and
user-owned credentials. Those credentials are optional future work and are not
required for folder-backed sync to work.
