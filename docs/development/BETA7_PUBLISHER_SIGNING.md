# Permanent publisher signing setup (Beta.7)

Status: **architecture implemented; owner key generation and secret setup
required.** The owner keeps custody of every private key. Agents, repositories
and build logs must never receive a private key.

This is the operating guide for signing GNF Sync, RecompLauncher and every
future official GNF extension. The matching key ring implementation is in
`src/main/services/plugins/plugin-publishers.ts` and
`src/main/branding.ts`.

## Chosen key identity

Use a new key id for the rotation. The examples below use:

```text
gg.gamesnotfound.extensions.2026
```

The old id `gg.gamesnotfound.extensions` stays in the launcher key ring as
`legacy` until installed packages have moved. It is never deleted from history.

## 1. Generate the key on your Windows PC

Use PowerShell 7 or Windows PowerShell 5.1 on a machine you control. Node.js 22
is already required by the launcher build. Work outside the repository.

```powershell
$keyId = "gg.gamesnotfound.extensions.2026"
$keyDir = Join-Path $env:USERPROFILE "GNF-Publisher-Key-$keyId"
New-Item -ItemType Directory -Force -Path $keyDir | Out-Null

node -e 'const fs=require("fs");const crypto=require("crypto");const {privateKey,publicKey}=crypto.generateKeyPairSync("ed25519");fs.writeFileSync(process.argv[1],privateKey.export({type:"pkcs8",format:"pem"}));fs.writeFileSync(process.argv[2],publicKey.export({type:"spki",format:"pem"}));' "$keyDir\private.pem" "$keyDir\public.pem"

# Restrict the private key to your Windows account.
icacls "$keyDir\private.pem" /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

Get-Content "$keyDir\public.pem"
```

The public key is safe to share. The private key must never be pasted into chat,
committed, placed in a repository, uploaded to a normal cloud drive, or attached
to an issue.

Record the fingerprint for release notes:

```powershell
node -e 'const fs=require("fs");const crypto=require("crypto");const key=crypto.createPublicKey(fs.readFileSync(process.argv[1]));console.log(crypto.createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex"));' "$keyDir\public.pem"
```

## 2. Back up the private key before using it

Make at least two offline copies on encrypted media:

1. A BitLocker-encrypted USB drive or an encrypted archive with a long,
   unique passphrase.
2. A second offline copy stored separately from the first.

Verify each copy by comparing SHA-256 hashes on the original and the backup:

```powershell
Get-FileHash "$keyDir\private.pem" -Algorithm SHA256
Get-FileHash "E:\GNF-Backup\private.pem" -Algorithm SHA256
```

Do not store the only copy on the same PC that runs the signing workflow. If the
key is lost, generate a new key id and rotate again; do not reuse an id.

## 3. Register the public key

Copy `public.pem` into the extensions repository as exactly:

```text
keys/gg.gamesnotfound.extensions.2026.pem
```

Commit and push only the public key. Or upload that one file through the GitHub
web editor.

The filename must match the key id used when signing. The signing workflow
refuses to run if this file is absent.

## 4. Configure the GitHub Actions secret

Repository: `kidseib/gnf-launcher`.

### GitHub web UI

1. Open **Settings → Secrets and variables → Actions**.
2. Select **New repository secret**.
3. Name: `GNF_PLUGIN_PRIVATE_KEY`.
4. Value: the complete contents of `private.pem`, including the
   `BEGIN PRIVATE KEY` and `END PRIVATE KEY` lines.
5. Save.

### GitHub CLI on Windows

```powershell
Get-Content "$keyDir\private.pem" -Raw |
  gh secret set GNF_PLUGIN_PRIVATE_KEY --repo kidseib/gnf-launcher

gh secret list --repo kidseib/gnf-launcher
```

The list command shows only the secret name and update time. It never prints the
value. Do not run commands that echo, log or base64-print the private key.

## 5. Tell the maintainer the public key is registered

After steps 3 and 4, send only:

- the key id;
- the public key or fingerprint;
- confirmation that `GNF_PLUGIN_PRIVATE_KEY` is configured.

The launcher key ring then changes to:

| Key id                             | Status   | Purpose                                                 |
| ---------------------------------- | -------- | ------------------------------------------------------- |
| `gg.gamesnotfound.extensions`      | `legacy` | Existing signed installs and approved rollbacks         |
| `gg.gamesnotfound.extensions.2026` | `active` | New installs, migrations and every future signed update |

The old key is not removed. Existing packages must keep verifying, and a
deliberate key removal in Settings must stay effective across restarts.

## 6. Sign release packages

After the key-ring launcher and public key are in place, dispatch **Package and
sign provider** with the new key id:

```text
provider: sync-provider
publisher_key_id: gg.gamesnotfound.extensions.2026
extensions_ref: main
```

Repeat for `recomplauncher-provider`, `gog-provider` and later
`itch-provider` updates. The workflow:

- checks all provider tests;
- fails closed when the secret or registered public key is missing;
- writes the private key to an ephemeral `0600` file;
- verifies the private key against `keys/<key-id>.pem`;
- signs the manifest and source with the requested key id;
- uploads only the signed package and checksum artifact;
- never publishes an index, a release or a package.

Publishing remains a reviewed, separate step. Each new package needs its own
index entry with the exact version, SHA-256, permissions, minimum launcher
version and `publisherKeyId`.

## Rotation safety rules

- New installs require an `active` key.
- An existing package may move from a `legacy` or `retired` official key to the
  `active` key only for the same plugin id, only to a greater version, and only
  once the launcher contains both public keys.
- A package may not move back to an older key.
- A `retired` key continues to verify already installed code and approved
  rollbacks, but cannot sign newer versions.
- Removing a key in Settings disables its packages and is not silently undone by
  a restart. The launcher seeds each ring key once, per key id.
- A package signature must match the index entry's `publisherKeyId`, when the
  index provides one.
- Unsigned packages remain disallowed for repository installs.

## Current validation

The launcher tests install a real package signed by the original key through the
key ring, cover a one-way move to the active key, reject a reverse move and an
index/signature key mismatch, rebind a rollback, and prove a removed key stays
removed after restart.

On 2026-12-05, workflow run
[`47491628000`](https://github.com/kidseib/gnf-launcher/actions/runs/47491628000)
was dispatched with the original key id and no signing secret. The extensions
tests passed, then **Require registered public key and signing secret** failed,
signing was skipped and the upload step produced no artifact. That is the
required fail-closed result. No package was signed and no index or release was
written.

The original key is still the only ring key. The rotation key cannot be added
until the owner generates it and registers its public PEM.
