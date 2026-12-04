# Hydra More Integrations 4.4.2-mi.17

This release closes the remaining review findings from `mi.16` without adding
new services or setup steps.

## RecompLauncher works on every official install

- The Flatpak app id is now read from
  `~/.var/app/com.recomplauncher.RecompLauncher/data/com.recomplauncher.app/library.json`.
  The previous candidate used the Tauri identifier as the sandbox id, so Flatpak
  users saw “Not detected”.
- Portable and custom data folders can point Hydra at their library with
  `RECOMPLAUNCHER_LIBRARY_PATH`; the card explains this when detection fails.
- The RecompLauncher card now has **Refresh**, so opening RecompLauncher after
  the Settings page no longer leaves Import disabled until a reload.

## Trust and Save Sync edge cases

- A verified plugin with no publisher binding and no readable signature is now
  disabled and cannot be re-enabled; it reports `plugin/publisher-key-missing`.
- A crash-truncated `save-sync-machine-id` is replaced atomically instead of
  permanently breaking the Save Sync overview.

## Verification

Local validation for this checkpoint is recorded in `docs/development/CHECKPOINTS.md`:
`typecheck` exit 0, full suite **3041 tests / 3025 pass / 0 fail / 16 skipped**,
`format-check` clean and `npm run build` exit 0 (`out/main/plugin-host.js`
present). Windows and Linux release workflows build these changes before
publication. Windows builds remain unsigned.
