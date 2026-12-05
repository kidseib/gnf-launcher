# GNF publisher key rotation plan (Beta.7)

Status: **complete through signing on 2026-12-05; index publication pending.**
The launcher contains an ordered publisher key ring, forward-only official key
migration, version cutoffs, signature/index key binding and
revocation-preserving seeding. The new key is active and has signed three
staged provider packages. The original private key remains unavailable; its
public key is retained as `legacy`. Setup and evidence are in
[`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md).

## Implementation status

- Key-ring source: `src/main/services/plugins/plugin-publishers.ts`.
- Embedded ring: `src/main/branding.ts` (`extensions.publishers`).
- The original key is `legacy`; `gg.gamesnotfound.extensions.2026` is the only
  `active` key and is registered in both repositories.
- Seeding is per key id, so removing an official key in Settings survives a
  restart while a newly added ring key is seeded exactly once.
- New installs use the active key. During the overlap, an official `legacy`
  key may still install versions at or below its `maxPackageVersion`; retired
  keys cannot start new installs. Installed packages accept legacy and retired
  keys. A key move is allowed only to the active key, only forward and only for
  the same plugin id.
- Repository index entries may declare `publisherKeyId`; a mismatch with the
  signed package is refused.
- Rollback rebinds the registry to the restored package's signature key.
- The signing workflow only signs with the key marked `active` in the launcher
  ring. It fails closed when the secret or `keys/<key-id>.pem` is missing, and
  the legacy key is verification-only.

## Current trust root

| Item                 | Value                                                                     |
| -------------------- | ------------------------------------------------------------------------- |
| Active key id        | `gg.gamesnotfound.extensions.2026`                                        |
| Active public key    | `MCowBQYDK2VwAyEAG+N+uNk2n89IR5Uk9TuYUgdtuekuyvLgmzMSwraf+yk=`            |
| SHA-256 of SPKI DER  | `c956bd04702b70dbcc5b46f028b26ab2c22563c5e1d969085b6c4f7c251c202c`        |
| Legacy key id        | `gg.gamesnotfound.extensions`                                             |
| Legacy public key    | `MCowBQYDK2VwAyEAgYEh4IsoWMnYADI97DmU+WfWHo6cysTktoYv6zneMMo=`            |
| Embedded in launcher | `src/main/branding.ts` (`extensions.publishers`)                          |
| Public key files     | `kidseib/gnf-extensions` `keys/gg.gamesnotfound.extensions{,.2026}.pem`   |
| Private key path     | `publisher-signing` environment secret `GNF_PLUGIN_PRIVATE_KEY`           |
| Signing workflow     | `.github/workflows/package-provider.yml` (artifact-only; never publishes) |
| Verification code    | `src/main/services/plugins/plugin-service.ts` (`assertManagedPublisher`)  |

The private keys are not in either repository, not in the workspace, and not
recoverable from the public keys. The 2026 private key is stored only in the
Actions secret, an owner-only local file, and an AES-256 encrypted archive on a
removable drive. The archive passphrase is DPAPI-protected locally.

## Why a rotation is not a key replacement

Installed packages bind to a publisher key id. Before the key ring, the launcher:

- embeds one official publisher key;
- seeds that key into a profile once, and records the seed so a deliberate
  removal is not undone on restart;
- verifies every repository package against trusted keys and requires a
  verified signature for repository installs;
- refuses an update that changes the publisher key for an installed plugin
  (`plugin/publisher-mismatch`);
- requires the official key for the managed itch.io and RecompLauncher ids
  (`plugin/managed-publisher-required`).

Replacing the single key would make existing signed packages fail verification
or make their updates impossible. The rotation therefore needs a key ring and
an explicit overlap window, not a swap.

## Implementation sequence (gates 1 and 2 approved)

### 1. Create the new key offline

Completed on 2026-12-05 with the owner's authorization. The private key was
generated outside both repositories, written with an owner-only ACL, and copied
to an AES-256 encrypted removable archive whose passphrase is DPAPI-protected;
the plaintext removable copy was removed after a hash-verified restore. No
private byte entered chat, a repository or a log.

- Generate an Ed25519 key pair on a machine the owner controls, outside the
  repository.
- Use a new key id, for example `gg.gamesnotfound.extensions.2026`.
- Record the public key fingerprint in the release notes.
- Store the private PEM only in the GitHub Actions secret
  `GNF_PLUGIN_PRIVATE_KEY` (or a new `GNF_PLUGIN_PRIVATE_KEY_NEXT` during the
  overlap). Never commit it, paste it into chat, or put it in a build log.
- Keep the old public key and key id. They remain verification material.

### 2. Ship a key-ring launcher before signing with the new key

Implemented:

- The single `publisherKeyId` / `publisherPublicKeyPem` fields are replaced by
  an ordered list of official publishers, each with `keyId`, `publicKeyPem`,
  `status` (`active`, `legacy`, `retired`) and optional version bounds.
- Every official key is seeded into `trusted-keys.json` once per key id, so a
  deliberate removal survives restarts while a newly added ring key is seeded.
- `assertManagedPublisher` accepts official keys, including a bounded legacy
  key for a fresh install, and a legacy/retired key for already installed
  packages. It refuses a key absent from the ring or with a mismatched PEM.
- Official migration is forward-only: a package may move to the active key only
  for the same plugin id, and only to a greater version. Non-official keys still
  cannot take over an official plugin id.
- Repository index entries may bind a version to `publisherKeyId`; a signature
  mismatch is refused.
- Rollback rebinds the restored package to its actual signature key.
- The old-signature compatibility test installs a real package signed by the
  original key through the ring.

### 3. Configure the new signing secret and prove the workflow

Implemented:

- `.github/workflows/package-provider.yml` signs only with the active key and
  its matching `keys/<key-id>.pem`; the original `legacy` key cannot sign.
- Tests run in a secret-free job. The signing job runs only from `development`
  (enforced by the `publisher-signing` environment and a pre-secret check),
  uses the launcher-owned `scripts/package-provider.sh`, checks the approved
  provider id/version table, and verifies the emitted signature, checksum and
  source match before upload.
- It fails closed when the secret or public key is missing, never writes an
  index and never creates a release.

Completed:

- Public PEM committed to extensions `main` at `9a436fc`.
- `GNF_PLUGIN_PRIVATE_KEY` configured and verified through the Actions secrets
  API; the value was never printed.
- Launcher ring activated in `6158ea0a8`.
- Three default-dispatch signing runs succeeded: `47577227728`, `47577231283`
  and `47577235126`. A hardened re-sign of GNF Sync (`47580647641`) then
  passed the split test/sign jobs and the pre-upload verifier.

### 4. Sign the staged packages

Signed on 2026-12-05, in this order:

1. `gg.gamesnotfound.sync` 1.0.0 (`2d05eb3b…`)
2. `gg.gamesnotfound.recomplauncher` 1.0.3 (`461c13f1…`)
3. `gg.gamesnotfound.gog` 0.2.0 (`efc750f6…`)

Index publication is still pending and must happen only after a launcher
containing the key ring is available to testers.

Each package gets a new index entry with its version, SHA-256, permissions,
`minHydraVersion` set to the first launcher release that contains the key ring,
and `publisherKeyId` set to the active key. Keep the old entries and old
packages available for rollback.

### 5. Retire the old key without breaking installs

- After the support window, mark the old key `retired` in the launcher ring.
- A retired key still verifies packages that are already installed and still
  permits rollback to an already approved version.
- Repository installs and updates signed by a retired key are refused for
  versions published after the cutoff. The index must not offer them.
- Removing the old public key entirely is a later, separate decision. It would
  strand existing installs and should require an explicit migration release.

## Backward-compatibility tests

The launcher tests cover the old-signature install, key-ring seeding, one-way
migration, reverse transition refusal, repository key binding, rollback
rebinding and revocation across restart. A dispatch without a secret (run
`47491628000`) failed at the key/secret gate, skipped signing and produced no
artifact. With the secret configured, the three 2026-key runs passed the gate,
signed and uploaded only verified packages.

- old signed package installs and runs with the key-ring launcher;
- new signed package installs with the active key;
- update from old key to new key for the same plugin id succeeds once;
- update from new key back to old key is refused after the cutoff;
- a non-official key still cannot take over an official plugin id;
- a package whose signature key id does not match the index entry is refused;
- an installed old-key package survives a restart after the old key is marked
  retired;
- rollback to the previous signed version still verifies;
- removing a key from `trusted-keys.json` disables the affected package and is
  not silently reseeded;
- the signing workflow produces an artifact and no publication when the secret
  is present, and fails closed when it is absent.

## Approval gates

1. **Key generation and custody.** Approved. The owner generates the key outside
   the repository, keeps the private PEM in the Actions secret, and commits only
   the public PEM.
2. **Trust-root change.** Approved and implemented. The ring shape, forward-only
   transition and retirement cutoff are in the launcher.
3. **Signing and publication.** Signing is complete for GNF Sync 1.0.0,
   RecompLauncher 1.0.3 and GOG 0.2.0. Index publication remains a separate
   reviewed step and has not happened.
4. **Old-key retirement.** Not yet scheduled. The old key stays `legacy` until
   testers have the key-ring launcher and installed packages have moved.

The signed packages carry the official 2026 key. Installing an unsigned package
still requires the explicit `allowUnsigned` setting, and repository installs
still require a verified signature. No test or local key may be presented as
the official publisher key.
