# Local Tuber release notes

## 0.7.0 · Windows public beta

Try Local Tuber with Pixel or your own artwork. Animate your avatar from a microphone or OBS, switch looks with hotkeys and trigger temporary actions from streaming tools. This beta brings the preview features together for wider testing. The focus is keeping your setup intact across restarts, updates and moves between editions.

- **Windows x64** requires Microsoft Edge WebView2. Both packages are unsigned. Windows may show an unknown publisher warning. [Verify your download](docs/release.md#verify-the-download).
- Choose `Local-Tuber_0.7.0_x64-setup.exe` for a Start menu installation or extract `Local-Tuber_0.7.0_x64-portable.zip` into a writable folder.
- **Upgrading?** [Export a backup](README.md#backup-and-recovery), close Local Tuber and update the same edition. Keep the portable `Data` folder. To switch editions, import your backup and review conflicts. Restoring turns off capture, hotkeys and integrations and requires new client tokens.
- **Still under review** are accessibility across display setups, sustained performance and microphone timing. macOS and Linux builds remain experimental.

[Try a beta scenario](docs/beta.md) or [send feedback](https://github.com/uptimeZERO/local-tuber/issues/new?template=beta-feedback.yml). Please keep your backup files and credentials private.

## 0.6.8 · Preview

- Save your setup as a single `.ltbackup` file in **Settings → Backups**. Move between installed and portable editions directly from another data folder, including from the first setup screen.
- Review duplicate presets and shortcut conflicts before applying changes. Choose **Keep both** or **Overwrite** without losing unrelated presets.
- Restores restart the app with audio capture, hotkeys and integrations off. Review your input and issue fresh tokens for imported clients. Backups exclude passwords and tokens.
- Existing profiles get an automatic backup before application upgrades. A failed restore rolls back changes.

## 0.6.7 · Preview

Windows x64 now offers an unsigned installer and a portable ZIP. Extract the whole ZIP to a writable folder and run `local-tuber.exe`. Keep the marker file and the `Data` folder with the app when moving or updating it. The portable edition has separate settings, artwork and OBS credentials. Saved passwords stay on the original PC.

## 0.6.6 · Preview

**Windows x64** is the tested desktop target. **macOS** on Apple Silicon and Intel and **Linux x64** packages are experimental. This is a preview for testing before 1.0.

### What you can do

- Get on stream with Pixel or bring your own idle and speaking artwork. The setup guide walks you through choosing an input, tuning detection and creating a transparent browser source.
- Make your voice drive more than a mouth movement. Adjust individual effects with mic influence, try them privately, then switch looks with presets and global hotkeys.
- Trigger timed reactions from the Actions tab or connect Streamer.bot and other local tools. Integrations and hotkeys start disabled.

### Changes since 0.6.5

- The [new guide](README.md#installation) starts with a working avatar, then walks through customisation. Advanced automation examples have a [dedicated reference](docs/automation.md).
- Packages now include the MIT licence, permission to use Pixel and a per-platform inventory of third-party components. The packaging workflow verifies its SHA-256 manifest before uploading each artifact.
- No preset or audio migration is required for this update.

### Installing and upgrading

See [installation](README.md#installation) and [backup and recovery](README.md#backup-and-recovery). Quit Local Tuber before upgrading. Keep a copy of your app data, including media, if you might need to roll back. Refresh an existing browser source once after the update.

### Known limitations

- The Windows preview is unsigned. macOS packages are ad hoc signed and may be blocked by Gatekeeper. Linux codecs and shortcut support vary by desktop.
- Local Tuber’s overlay is readable by other programs on the same computer. Keep integration tokens private. OBS WebSocket follows OBS mute, while direct capture follows Local Tuber’s own mute control.
- Browser sources must be on the same computer. Test WebM transparency in your streaming software before going live. A 30-minute Windows test is documented in the [roadmap](PNGTuber-Plan.md). Cross-platform verification and a repeat run with automatic desktop preview suspension remain open.
