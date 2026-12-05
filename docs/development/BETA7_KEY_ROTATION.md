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
| Embedded in launcher | `src/main/branding.ts` (`extensions.publisherPublicKeyPem`)               |
| Public key file      | `kidseib/gnf-extensions` `keys/gg.gamesnotfound.extensions.pem`           |
| Private key path     | GitHub Actions secret `GNF_PLUGIN_PRIVATE_KEY` (currently unset)          |
| Signing workflow     | `.github/workflows/package-provider.yml` (artifact-only; never publishes) |
| Verification code    | `src/main/services/plugins/plugin-service.ts` (`assertManagedPublisher`)  |

The private key is not in either repository, not in the workspace, and not
recoverable from the public key. A 403 on repository-secret reads only proves
the current token cannot inspect the secret; the signing workflow itself shows
the secret is not configured, because its signing step is skipped.

## Why a rotation is not a key replacement

Installed packages bind to a publisher key id. The launcher currently:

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

## Approved sequence (for owner review)

### 1. Create the new key offline

- Generate an Ed25519 key pair on a machine the owner controls, outside the
  repository.
- Use a new key id, for example `gg.gamesnotfound.extensions.2027`.
- Record the public key fingerprint in the release notes.
- Store the private PEM only in the GitHub Actions secret
  `GNF_PLUGIN_PRIVATE_KEY` (or a new `GNF_PLUGIN_PRIVATE_KEY_NEXT` during the
  overlap). Never commit it, paste it into chat, or put it in a build log.
- Keep the old public key and key id. They remain verification material.

### 2. Ship a key-ring launcher before signing with the new key

- Replace the single `publisherKeyId` / `publisherPublicKeyPem` fields with an
  ordered list of official publishers, each with `keyId`, `publicKeyPem`,
  `status` (`active`, `legacy`, `retired`) and optional version bounds.
- Seed every official key into `trusted-keys.json`. Keep the existing
  seed-once marker semantics for each key id.
- `assertManagedPublisher` accepts an active key for new installs and a
  `legacy` key for already installed packages. It must not accept a key that
  is absent from the ring or whose PEM does not match the ring.
- Keep `plugin/publisher-mismatch` for non-official keys. Add a narrowly scoped
  transition rule: an update may move from a `legacy` official key to the
  `active` official key only when both key ids are official, the plugin id is
  unchanged, and the new package version is greater. The registry records both
  key ids for audit.
- Add an optional `publisherKeyId` to repository index entries and require the
  downloaded package signature to match it. This lets the index state which
  official key signed a version without weakening package verification.
- This launcher release must still verify and run every package signed by the
  old key. It can be released without any new signed package.

### 3. Configure the new signing secret and prove the workflow

- Update `scripts/package-provider.sh` and
  `.github/workflows/package-provider.yml` to accept a key id and the matching
  public-key path instead of hardcoding the old id.
- Run the workflow in artifact-only mode with a throwaway package. Verify:
  - the workflow fails closed if the secret is absent;
  - the signature verifies against the new public key;
  - the workflow never writes an index or release.
- Do not enable publication from this workflow. Publication remains a separate,
  reviewed step.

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

Add tests before any trust-root change ships:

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

No code or release change should happen until the owner approves:

1. **Key generation and custody.** Who generates the key, where the private PEM
   is stored, and who can read the secret.
2. **Trust-root change.** The key-ring shape, the transition rule and the
   retirement cutoff.
3. **Signing and publication.** Which packages and index versions are approved
   for the active key.
4. **Old-key retirement.** The date and the minimum launcher version that must
   be in use before repository installs from the old key are refused.

Until gates 1 and 2 are approved, GNF Sync remains unsigned. Installing an
unsigned package requires the explicit `allowUnsigned` setting, and repository
installs still require a verified signature. No test or local key may be
presented as the official publisher key.
