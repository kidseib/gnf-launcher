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

   Before the tag exists, the script writes the download buttons and leaves the
   report links empty, because the SHA-256 values come from the published
   release. Run it again after the release publishes to fill them in.

3. Run `yarn format-check`.
4. Commit, then tag `v<version>` and push the tag. The release workflows build,
   test and publish the assets, but they do not edit the README, so step 2 must
   run before the tag.

The README must not link to `releases/latest`: every GNF release is marked as a
prerelease on GitHub, so that URL skips them all.

## VirusTotal scans (one-time setup)

1. Make a free VirusTotal account at
   <https://www.virustotal.com/gui/my-apikey> and copy the API key.
2. In GitHub open **Settings → Secrets and variables → Actions → New repository
   secret**. Name it `VIRUSTOTAL_API_KEY` and paste the key. Never put the key
   in a file in this repository, an issue, a log or a release note.
3. The release workflows run
   `node scripts/virustotal-scan.mjs --dist dist --release-notes` after they
   publish. With no secret the step prints `skipped, no key` and the release
   still succeeds.
4. The scan uploads each build to VirusTotal. The build then has a public report
   page and joins the public VirusTotal dataset. That is intended for these
   builds.
5. The free API allows 4 requests per minute and non-commercial use only. GNF is
   free, so the free tier is allowed. Expect a release scan to take a few minutes
   because of the wait between calls.
6. After the tag is published, run `node scripts/update-download-links.mjs` to
   put the report links in the README. It reads the SHA-256 of each asset from
   GitHub. Pass `--results virustotal-results.json` to include the detection
   counts from a scan.
