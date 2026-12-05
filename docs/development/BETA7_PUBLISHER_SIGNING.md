# Permanent publisher signing setup (Beta.7)

Status: **configured and proven on 2026-12-05.** The owner authorized generation
on their Windows PC; the private key stayed outside both repositories, was
never printed, committed, uploaded as an artifact or logged, and is now the
`GNF_PLUGIN_PRIVATE_KEY` secret on the `publisher-signing` environment. The original private key remains
unavailable. The owner keeps custody of every private key.

This is the operating guide for signing GNF Sync, RecompLauncher and every
future official GNF extension. The matching key ring implementation is in
`src/main/services/plugins/plugin-publishers.ts` and
`src/main/branding.ts`.

## Chosen key identity

```text
gg.gamesnotfound.extensions.2026
```

| Item         | Value                                                              |
| ------------ | ------------------------------------------------------------------ |
| Public key   | `MCowBQYDK2VwAyEAG+N+uNk2n89IR5Uk9TuYUgdtuekuyvLgmzMSwraf+yk=`     |
| SPKI SHA-256 | `c956bd04702b70dbcc5b46f028b26ab2c22563c5e1d969085b6c4f7c251c202c` |
| Public file  | `gnf-extensions` `keys/gg.gamesnotfound.extensions.2026.pem`       |

The old id `gg.gamesnotfound.extensions` stays in the launcher key ring as
`legacy` until installed packages have moved. It is never deleted from history.

## 1. Generate the key on your Windows PC

The 2026 key has already been generated. This section is retained for the next
rotation; always use a new key id. Use PowerShell 7 or Windows PowerShell 5.1 on
a machine you control. Node.js 22 is already required by the launcher build.
Work outside the repository.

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

The 2026 primary key has an owner-only ACL. Its removable copy is
`gnf-publisher-key-gg.gamesnotfound.extensions.2026.7z`, an AES-256 archive with
header encryption; the plaintext file was removed. The passphrase is stored in
a DPAPI-protected file under the primary key folder and was never printed. The
archive was extracted back and its private key hash matched; listing it without
the passphrase fails. `show-backup-passphrase.ps1` in the key folder displays the
passphrase to the owner for entry into a password manager. BitLocker is **off**
on that drive, so the encrypted archive is the at-rest protection; enable
BitLocker as defense in depth.

Verify a backup by restoring it to a temporary folder and comparing the private
key SHA-256 with the primary. Never leave the restored copy behind.

The encrypted archive protects against theft of the removable drive. The
passphrase is currently DPAPI-protected **on the signing PC**, so loss of that
PC is not recoverable until the owner records the passphrase in a password
manager or another off-PC location. That is the one remaining owner action. If
the key is lost, generate a new key id and rotate again; do not reuse an id.

## 3. Register the public key

The 2026 public key is registered at exactly:

```text
keys/gg.gamesnotfound.extensions.2026.pem
```

It was pushed to extensions `main` in `9a436fc`. Only the public PEM is in the
repository. The filename must match the key id used when signing; the signing
workflow refuses to run if this file is absent.

## 4. Configure the environment secret

The secret is configured: `GNF_PLUGIN_PRIVATE_KEY` was set on the
`publisher-signing` environment on `kidseib/gnf-launcher` on 2026-12-05 and
verified through the Actions secrets API. It is deliberately not a
repository-wide secret, so a workflow that does not attach to that branch-
restricted environment cannot read it. The value was piped from the protected
file into `gh secret set`; it was never printed. The commands below remain the
procedure for a future rotation.

Repository: `kidseib/gnf-launcher`; environment: `publisher-signing`.

### GitHub web UI

1. Open **Settings → Environments → publisher-signing**.
2. Under **Environment secrets**, select **Add secret**.
3. Name: `GNF_PLUGIN_PRIVATE_KEY`.
4. Value: the complete contents of `private.pem`, including the
   `BEGIN PRIVATE KEY` and `END PRIVATE KEY` lines.
5. Save. Do not add it as a repository secret.

### GitHub CLI on Windows

```powershell
Get-Content "$keyDir\private.pem" -Raw |
  gh secret set GNF_PLUGIN_PRIVATE_KEY --repo kidseib/gnf-launcher --env publisher-signing

gh secret list --repo kidseib/gnf-launcher --env publisher-signing
```

The list command shows only the secret name and update time. It never prints the
value. Do not run commands that echo, log or base64-print the private key.

## 5. Launcher ring registration

The ring was activated in `6158ea0a8`: the new key is `active`, the original is
`legacy`, and both public PEMs remain embedded. `src/main/branding.test.ts`
guards that order so the original cannot be dropped accidentally.

| Key id                             | Status   | Purpose                                                 |
| ---------------------------------- | -------- | ------------------------------------------------------- |
| `gg.gamesnotfound.extensions`      | `legacy` | Existing signed installs and approved rollbacks         |
| `gg.gamesnotfound.extensions.2026` | `active` | New installs, migrations and every future signed update |

The old key is not removed. Existing packages must keep verifying, and a
deliberate key removal in Settings must stay effective across restarts.

## 6. Sign release packages

On 2026-12-05, **Package and sign provider** succeeded three times with the new
key id:

| Provider                  | Run           | Version | SHA-256                                                            |
| ------------------------- | ------------- | ------- | ------------------------------------------------------------------ |
| `sync-provider`           | `47580647641` | 1.0.0   | `2d05eb3ba6414e0181f6d97512eb7126ad738790c6606c8a238ffd0e76643880` |
| `recomplauncher-provider` | `47577231283` | 1.0.3   | `461c13f1aa7c0efa5d8d40375617fc7e8eac82b9dedb08660fbf58867136f3f0` |
| `gog-provider`            | `47577235126` | 0.2.0   | `efc750f62d4d23fc9c88adc4ed9cc5b46ac05ea0839e466a9587f28920d013eb` |

Each artifact verified against the registered public key, matched its approved
provider identity, matched its staged source after line-ending normalization,
contained only `manifest.json`, `index.js` and `signature.json`, and passed its
recorded SHA-256. No index or
release was published. The same check is reproducible with
`scripts/verify-provider-artifact.mjs` in the launcher repository.

GitHub retains workflow artifacts for 14 days. Verified copies and checksums
were also placed in the owner's removable signing backup under
`signed-packages/2026-12-05/`; if they are lost, re-running the workflow is the
recovery path. The workflow now writes basename-only `.sha256` files and refuses
to sign unless `extensions/keys/<key-id>.pem` matches the active embedded ring
key.

To sign another package, dispatch **Package and sign provider** with the key id:

```text
provider: sync-provider
publisher_key_id: gg.gamesnotfound.extensions.2026
```

Repeat for `recomplauncher-provider`, `gog-provider` and later
`itch-provider` updates. Dispatch from `development`: the `publisher-signing`
environment allows only that branch, and the workflow checks it again before the
secret is read. The workflow:

- runs provider tests in a separate job with no secret;
- checks out the exact extensions commit that passed those tests;
- fails closed when the secret or registered public key is missing;
- checks the source manifest against the approved provider id/version table in
  `scripts/provider-identities.mjs`;
- requires `keys/<key-id>.pem` to match the **active** embedded ring key;
- writes the private key to an ephemeral `0600` file;
- runs the launcher-owned `scripts/package-provider.sh`, never a packager from
  the extensions checkout;
- verifies the emitted signature key id, archive checksum, source match and
  Ed25519 signature with `scripts/verify-provider-artifact.mjs` before upload;
- fails closed unless the source manifest matches the approved id/version entry
  in `scripts/provider-identities.mjs` (update that table deliberately when a
  provider release changes);
- uploads only the signed package, checksum and verification log;
- never publishes an index, a release or a package.

Publishing remains a reviewed, separate step. Each new package needs its own
index entry with the exact version, SHA-256, permissions, minimum launcher
version and `publisherKeyId`.

## Rotation safety rules

- New packages use an `active` key. During the rotation overlap, a `legacy`
  official key may still install its already-published versions up to its
  `maxPackageVersion`; a `retired` key cannot start a new install.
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
removed after restart. The embedded-ring test also proves the original is
`legacy` and exactly one rotation key is `active`.

Workflow run
[`47491628000`](https://github.com/kidseib/gnf-launcher/actions/runs/47491628000)
remains the fail-closed proof: without the secret, the gate stopped before
signing and produced no artifact. With the configured secret, the three runs in
section 6 passed the same gate, signed, removed the ephemeral key and uploaded
only the signed archives and checksums.

The public key is registered and active; no further key generation is pending.
