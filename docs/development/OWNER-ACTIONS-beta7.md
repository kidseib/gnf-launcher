# Beta.7 — what needs you, and nothing else

> **Resolved — kept as history.** Beta.7 was never published. The work shipped
> in the 1.0.x line; `1.0.11` is the current release. `1.0.8` never shipped.

Everything below is verified on the packaged Windows build from
[`47509028717`](https://github.com/kidseib/gnf-launcher/actions/runs/47509028717)
(`e7ca043f9`, SHA-256 `c696fbce4a1527ffd1d530d203a79dae7481da3dc732392071b80624277064a9`)
on a fresh isolated profile. Nothing in this file is an agent task.

## 1. Publisher key — resolved 2026-12-05

The owner authorized a new Ed25519 rotation key. The private key is outside both
repositories with an owner-only ACL and an AES-256 encrypted removable backup,
and was never printed, committed, uploaded as an artifact or logged. The
backup passphrase is DPAPI-protected in the primary key folder. **One owner
action remains:** run `show-backup-passphrase.ps1` there and record the
passphrase in a password manager before storing the removable drive offline.
`GNF_PLUGIN_PRIVATE_KEY` is configured as an environment secret on
`kidseib/gnf-launcher`; the public key
is on extensions `main`; and the launcher ring has the new key `active` with the
original `legacy`.

The official workflow signed GNF Sync 1.0.0, RecompLauncher 1.0.3 and GOG 0.2.0
with the new key. GNF Sync and RecompLauncher are staged as installable updates
in `gnf-extensions/index-beta.7.json`; GOG 0.2.0 is retained as a signed archive
but not indexed because bundled GOG 0.3.0 is newer. Nothing is published. A
launcher build containing the new ring must ship before those index entries are
offered. No further key generation or signing setup is needed; record the backup
passphrase described above.

## 2. Default download source (needs your decision)

Hydra's documentation is explicit that Hydra ships no download source and that
all sources are community-made. A fresh profile therefore starts with an empty
source list. If you want testers to get a source with no setup, tell me which
feed you want shipped and confirm you are comfortable pointing the launcher at
it; I will not choose a repack feed on your behalf.

## 3. Publication approval

Beta.7 was never tagged or published. Tag, release assets and update feeds were
left untouched at the time. `1.0.11` is now the current release. The five
release-gate checks in `docs/release-notes/1.0.0-beta.7.md` still need one pass
on your machine, then publication needs your explicit approval.

## What already works without you

- A fresh profile's Extensions browser shows itch.io, RecompLauncher and GOG from
  the default index, with no URL to paste.
- A signed provider installs and verifies against the official publisher key.
- A recolouring user theme reaches every GNF surface; no GNF element stays on a
  literal colour.
- GNF Sync ownership defaults off; Hydra Services defaults on.
- GOG browsing needs a GOG session and the bundled itch.io package declares no
  catalogue, so only RecompLauncher browses anonymously — that is a known gap,
  not a setting you need to change.
