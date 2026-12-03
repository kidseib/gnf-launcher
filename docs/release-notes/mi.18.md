# Hydra More Integrations 4.4.2-mi.18

This release fixes the Linux update feed published by `mi.17`.

## RPM assets match the update YAML

`electron-builder.yml` already builds an RPM and `mi-stable-linux.yml` already
lists one, but the release workflow only uploaded and checksummed the AppImage
and deb. An RPM client would have followed a URL that did not exist.

The Linux workflow now runs the packaged runtime smoke test against the RPM
payload, adds the RPM to `SHA256SUMS-linux.txt`, uploads it as a release
artifact and publishes it with the other Linux assets.

## Verification

This is a workflow-only change; the `mi.17` local validation is inherited.
The tag build verifies RPM creation, its runtime smoke test and its checksum
before publication. Windows builds remain unsigned.
