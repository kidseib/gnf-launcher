# Beta.7 — what needs you, and nothing else

Everything below is verified on the packaged Windows build from
[`47509028717`](https://github.com/kidseib/gnf-launcher/actions/runs/47509028717)
(`e7ca043f9`, SHA-256 `c696fbce4a1527ffd1d530d203a79dae7481da3dc732392071b80624277064a9`)
on a fresh isolated profile. Nothing in this file is an agent task.

## 1. Publisher key (blocks signing and GNF Sync)

The launcher repository currently has **zero** Actions secrets, so
`GNF_PLUGIN_PRIVATE_KEY` does not exist and the signing workflow can only stop at
its key gate.

1. On your own machine, run `tools/gnf-publisher-key-init.ps1`. It creates an
   Ed25519 key pair, locks the private key's ACL, refuses to overwrite an
   existing key and refuses to write inside a git repository.
2. Back up the private key somewhere you control. Do not commit it, do not paste
   it into a chat, and do not send it to an agent.
3. Add the private key contents as the `GNF_PLUGIN_PRIVATE_KEY` repository
   secret on `kidseib/gnf-launcher`.
4. Commit the matching public key to `kidseib/gnf-extensions` under
   `keys/<key-id>.pem` and register the key id as `active` in the official key
   ring.

After that, dispatch `Sign extension packages` to sign and publish GNF Sync and
a refreshed RecompLauncher package. The launcher already refuses unsigned
packages by default (`allowUnsigned=false`), so nothing unsigned can slip in.

## 2. Default download source (needs your decision)

Hydra's documentation is explicit that Hydra ships no download source and that
all sources are community-made. A fresh profile therefore starts with an empty
source list. If you want testers to get a source with no setup, tell me which
feed you want shipped and confirm you are comfortable pointing the launcher at
it; I will not choose a repack feed on your behalf.

## 3. Publication approval

Beta.7 is not tagged or published. Tag, release assets and update feeds are
untouched, and `v1.0.0-beta.6` remains the published prerelease. The five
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
