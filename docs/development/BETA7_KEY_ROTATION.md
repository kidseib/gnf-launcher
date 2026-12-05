# GNF publisher key rotation plan (Beta.7)

Status: **approved and implemented; owner key generation and secret setup
pending.** The launcher now contains an ordered publisher key ring, forward-only
official key migration, version cutoffs, signature/index key binding and
revocation-preserving seeding. No official package or release has been signed
with a new key yet. The original private key remains unavailable. Owner setup
instructions are in
[`BETA7_PUBLISHER_SIGNING.md`](./BETA7_PUBLISHER_SIGNING.md).

## Implementation status

- Key-ring source: `src/main/services/plugins/plugin-publishers.ts`.
- Embedded ring: `src/main/branding.ts` (`extensions.publishers`).
- The original key remains `active` until the new public key is registered,
  then becomes `legacy`; the new key becomes the only `active` key.
- Seeding is per key id, so removing an official key in Settings survives a
  restart while a newly added ring key is seeded exactly once.
- New installs require the active key. Existing installs accept legacy and
  retired keys. A key move is allowed only to the active key, only forward and
  only for the same plugin id.
- Repository index entries may declare `publisherKeyId`; a mismatch with the
  signed package is refused.
- Rollback rebinds the registry to the restored package's signature key.
- The signing workflow accepts any registered key id and fails closed when the
  secret or `keys/<key-id>.pem` is missing.

## Current trust root

| Item                 | Value                                                                     |
| -------------------- | ------------------------------------------------------------------------- |
| Publisher key id     | `gg.gamesnotfound.extensions`                                             |
| Public key           | `MCowBQYDK2VwAyEAgYEh4IsoWMnYADI97DmU+WfWHo6cysTktoYv6zneMMo=`            |
| SHA-256 of SPKI DER  | `8744013ea5c0284ac7c1b847edd2374707e16097b452e67336ea5d1cefc8749b`        |
| Embedded in launcher | `src/main/branding.ts` (`extensions.publishers`)                          |
| Public key file      | `kidseib/gnf-extensions` `keys/gg.gamesnotfound.extensions.pem`           |
| Private key path     | GitHub Actions secret `GNF_PLUGIN_PRIVATE_KEY` (currently unset)          |
| Signing workflow     | `.github/workflows/package-provider.yml` (artifact-only; never publishes) |
| Verification code    | `src/main/services/plugins/plugin-service.ts` (`assertManagedPublisher`)  |

The private key is not in either repository, not in the workspace, and not
recoverable from the public key. A 403 on repository-secret reads only proves
the current token cannot inspect the secret; the signing workflow itself shows
the secret is not configured, because its signing step is skipped.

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
- `assertManagedPublisher` accepts an active key for new installs and a
  legacy/retired key for already installed packages. It refuses a key absent
  from the ring or with a mismatched PEM.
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

- `scripts/package-provider.sh` and `.github/workflows/package-provider.yml`
  accept any registered key id and the matching `keys/<key-id>.pem`.
- The workflow verifies the Actions secret against that public key before
  signing, then checks the emitted signature key id.
- It fails closed when the secret or public key is missing, never writes an
  index and never creates a release.

Pending owner setup:

- Generate the key, commit only the public PEM, add `GNF_PLUGIN_PRIVATE_KEY`
  and run the workflow once with a throwaway package.

### 4. Sign the staged packages

Sign, in this order, after step 2 is available to testers:

1. `gg.gamesnotfound.sync` 1.0.0 (GNF Sync)
2. `gg.gamesnotfound.recomplauncher` 1.0.3
3. any other staged provider update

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
artifact. The happy signing path still needs the owner's secret.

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
3. **Signing and publication.** GNF Sync signing is approved in principle and
   blocked on the owner's secret. Index publication remains a separate reviewed
   step.
4. **Old-key retirement.** Not yet scheduled. The old key stays `legacy` until
   testers have the key-ring launcher.

GNF Sync remains unsigned by the official key. Installing an unsigned package
requires the explicit `allowUnsigned` setting, and repository installs still
require a verified signature. No test or local key may be presented as the
official publisher key.
