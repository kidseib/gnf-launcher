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

This is a workflow-only change; the `mi.17` source validation is inherited.
Windows `47012653430` and Linux `47012653649` passed typecheck, the full unit
suite, installer/portable/AppImage/deb/rpm builds, every packaged runtime
smoke check (including RPM) and checksum verification before publication.
The published portable/setup EXE, blockmap, AppImage, deb, RPM, update YAMLs
and SHA256SUMS all exist, and each asset `digest` matches its generated
SHA-256 line. Windows builds remain unsigned.
