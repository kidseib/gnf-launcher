# Release checklist

The download block at the top of `README.md` is generated. Do not edit it by
hand.

1. Set `version` in `package.json`.
2. Refresh the README download block:

   ```bash
   node scripts/update-download-links.mjs
   ```

   The script reads the version from `package.json` and rewrites only the text
   between `<!-- downloads:start -->` and `<!-- downloads:end -->`. It builds
   the tag `v<version>` and these asset names:
   - `gnf-launcher-<version>-setup.exe`
   - `gnf-launcher-<version>-portable.exe`
   - `gnf-launcher-<version>.AppImage`
   - `gnf-launcher_<version>_amd64.deb`
   - `gnf-launcher-<version>.x86_64.rpm`

   Pass a version to override the `package.json` value:
   `node scripts/update-download-links.mjs 1.0.12`.

   Pass `--check` to fail without writing when the block is stale. Use it before
   you push a tag.

3. Run `yarn format-check`.
4. Commit, then tag `v<version>` and push the tag. The release workflows build,
   test and publish the assets, but they do not edit the README, so step 2 must
   run before the tag.

The README must not link to `releases/latest`: every GNF release is marked as a
prerelease on GitHub, so that URL skips them all.
