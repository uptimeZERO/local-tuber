# Preparing a Local Tuber release

A successful build produces a test artifact. Keep the GitHub release in draft until the checks for each advertised platform pass. The [workflow](../.github/workflows/checks.yml) has read-only repository access.

For 1.0, Windows x64 is the stable target. Provide separate ZIPs for the unsigned NSIS installer and the portable edition. State this next to both downloads. Defer SignPath until after 1.0 and wait for eligibility before applying. Use GitHub Actions for macOS and Linux build and package checks. Label those targets experimental and identify untested behaviour explicitly.

## Prepare a Windows draft

1. Push the reviewed version and changelog to the default branch and wait for **Checks** to pass on that commit. Put the new release first in [CHANGELOG.md](../CHANGELOG.md) with a heading such as `## 0.7.0 · Windows public beta`.
2. Open [Actions → Prepare Windows release](https://github.com/uptimeZERO/local-tuber/actions/workflows/release.yml), choose **Run workflow** and leave the default branch selected. Leave **Preview notes and checksums only** unchecked to create a draft. Check it for a rehearsal that runs only the read-only job.
3. Follow the link in the job summary to review the draft, notes and three verified downloads. Complete the relevant [platform checks](#test-each-advertised-platform). Publish manually after maintainer approval.

The [release workflow](../.github/workflows/release.yml) derives the tag from `package.json`. Versions starting with `0.` are marked as pre-releases. It selects the latest matching **Checks** run triggered by a push or manual dispatch in this repository. The branch and commit must match. The summary links to the source run. No version entry, personal access token or local build is needed.

The first job verifies the two Windows ZIPs against their artifact digests and the CI manifest, writes a two-file `SHA256SUMS` and converts relative changelog links to GitHub links pinned to the commit. The run lists each ZIP separately and groups `notes.md` and `SHA256SUMS` in a metadata artifact. Only the draft job receives repository write access. It attaches both ZIPs and the checksums, then downloads all three again to compare their contents. Nothing is published automatically.

### If preparation stops

- **Missing, incomplete or expired build.** Run Checks again on the default branch. Wait for all jobs to pass and start a new release run. Checks artifacts expire after 14 days.
- **Version or checksum mismatch.** Inspect the failing file and source run. Correct the inputs and rebuild before retrying.
- **Existing tag or release.** The workflow leaves it alone. Inspect GitHub Releases for an existing or partially uploaded draft before retrying. If verification failed, keep it unpublished until the assets have been checked.
- **Write denied.** Check the repository’s Actions permissions and tag protection rules. Preview mode still works with read access.

To exercise both jobs locally with simulated GitHub requests, run `node tests/release-check.mjs`. Set `TUBER_RELEASE_FIXTURE` to a directory containing both original Windows ZIPs and `SHA256SUMS` to use real packages.

## Choose the build

1. Match the version in both npm files, Cargo manifest and lockfile, Tauri configuration, README badge and installer example, and [release notes](../CHANGELOG.md).
2. Use one reviewed commit for every artifact. Record its full SHA, the Checks run URL, runner OS and architecture. Verify each matrix job, including both Mac architectures. Retry runner allocation failures. A cancelled job leaves that target unverified.
3. Start from a clean checkout and take packages from the [Checks](https://github.com/uptimeZERO/local-tuber/actions/workflows/checks.yml) artifacts before they expire. Never upload the unbundled Windows smoke executable. It has a WebView debugging port.
4. Review `LICENSE`, `PIXEL.md`, `README.txt` and `THIRD-PARTY.txt` for each target. The inventory includes build tools and extracts available notices from the locked dependencies. Check any flagged upstream terms, nested or vendored code, fonts, media and installer components. Inspect AppImage libraries and GStreamer plugins separately. Keep required notices and corresponding source information with the distribution.

## Verify the download

For a single Windows release download, save the package and `SHA256SUMS` from the same release. In PowerShell, run `Get-FileHash -Algorithm SHA256 -LiteralPath '.\Local-Tuber_0.7.0_x64-portable.zip'`, substituting the exact filename you downloaded. Compare the full hash with the line for that filename. Stop if the line is missing or the hash differs. The script below is for a complete set of files.

See GitHub’s instructions for [downloading an artifact](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) and [managing a draft release](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).

Checks lists each ZIP separately. Download the matching manifest and verify the ZIPs before extraction. For a complete Linux set use `sha256sum -c *-SHA256SUMS`. For one Mac architecture use `shasum -a 256 -c *-SHA256SUMS` with just that architecture’s manifest in the directory. In Windows PowerShell use the following.

```powershell
$ErrorActionPreference = 'Stop'
$lines = @(Get-Content -LiteralPath .\SHA256SUMS)
if (!$lines.Count) { throw 'Empty checksum manifest' }
foreach ($line in $lines) {
  if ($line -notmatch '^([a-fA-F0-9]{64}) [ *]([^/\\:]+)$') { throw 'Invalid manifest line' }
  $expected = $Matches[1]
  $file = $Matches[2]
  if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
    throw "Checksum mismatch for $file"
  }
}
```

Confirm that the exact installer you plan to run appears in the manifest. A checksum detects a changed download. Check publisher signatures separately. If signing or notarisation changes any bytes, regenerate the hashes from the final files and test those exact files again.

## Test each advertised platform

Record pass, fail or untested with the operating system, architecture, package hash and observed result. Keep failures and exclusions in the release notes.

- [ ] Install on a clean machine without Node, Rust or a development server. Verify launch, first-run guidance, input permissions, screen reader labels, keyboard navigation, reduced motion, high DPI and mixed displays.
- [ ] Use direct capture in another streaming app with OBS closed, then check OBS WebSocket separately. Verify mute, device loss, reconnect and saved password retrieval and deletion. Use a disposable test credential.
- [ ] Load two poses and a transparent WebM, switch global presets and check a hotkey, queued action and revoked automation token. Check for a transparent background and correct colours in the actual streaming app.
- [ ] Minimise, restore and restart both apps. Check that the same URL reconnects and the preview and live avatar still respond. Run the [performance checks](../CONTRIBUTING.md#performance-and-stability-on-windows) on reference hardware. Check sustained load, memory, meter timing and end-to-end speech response.
- [ ] Upgrade an existing installation with a private backup. Verify artwork, presets, integration permissions and audio settings. Test recovery from an occupied port and a damaged settings file in a disposable profile.
- [ ] Test migration in both directions with a fresh profile and a partly recreated one. Try both conflict choices, repeated imports, long names, matching IDs with different names and hotkey collisions. Verify artwork, global preset links and hotkey targets. Check that secrets stay out of backups and sensitive features require reactivation.
- [ ] Restore a pre-upgrade backup. Verify ordinary launches, edits, deletions and imports create no automatic backups. Cancel an import and simulate a corrupt archive and a failed write. Verify the original profile and media remain intact.
- [ ] On Windows, test the installer and portable ZIP separately. Check the portable folder after moving it and upgrading it. Verify that installed settings and credentials are untouched, and that no private data or debugging flags ship. Confirm the unsigned status matches the release notes.
- [ ] Before promoting macOS or Linux to stable, verify macOS Developer ID signing and notarisation or Linux package installation, permissions, codecs and global shortcuts as applicable. Follow the [platform guide](../CONTRIBUTING.md#native-packages).

## Manual staging on GitHub

Use these steps if the automated draft is unavailable or a release needs different platforms.

For 0.7.0, select the two Windows downloads listed in the changelog. Generate a fresh `SHA256SUMS` covering just those final files. Each ZIP contains the licence and notices. Use absolute links to the tested revision for the [tester guide](beta.md), backup instructions and checksum steps in the release description. Check that the [feedback form](../.github/ISSUE_TEMPLATE/beta-feedback.yml) is available on the default branch before inviting testers.

Create a draft targeting the tested commit. Use a version tag such as `v0.7.0` and mark preview builds as pre-releases. Copy the relevant changelog entry, supported systems, signing status, known issues and upgrade guidance. For the Windows beta and 1.0, attach the unsigned installer ZIP and portable ZIP separately. Include notices in each distribution. Generate and attach a SHA-256 manifest covering the final downloads. Download the draft assets and verify their hashes and any inner manifests. Hold publication for maintainer approval.

For 1.0, also complete the [release definition](../PNGTuber-Plan.md#release-definition) and remove preview labels only for verified platforms. Keep unsupported targets out of the advertised downloads.
