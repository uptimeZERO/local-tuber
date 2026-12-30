# Test Local Tuber 0.7.0 on Windows

Can you get an avatar talking, close the app and come back to the same setup? Pick one test below and [tell us how it went](https://github.com/uptimeZERO/local-tuber/issues/new?template=beta-feedback.yml). Successful upgrades help us decide when Local Tuber is ready for 1.0.

## Before you start

Use the [Windows x64 installation guide](../README.md#installation). Both downloads are unsigned and require Microsoft Edge WebView2. Windows may show an unknown publisher warning. Check the [download hash](release.md#verify-the-download) before opening it. Test off stream.

If you already use Local Tuber, save a [private backup](../README.md#backup-and-recovery) outside the app folder first. Close the running copy before switching editions. To try the app with a clean profile, extract the portable ZIP into a new writable folder.

## Pick a test

### First stream

1. Open the app and follow the setup guide with Pixel. Choose a microphone and start capture.
2. Add the overlay URL as a browser source. Speak, pause and try **Test speaking** while silent. Only the desktop preview should respond to the test button.
3. Minimise Local Tuber, speak again, then restart it. Check that the browser source reconnects at the same URL and the avatar responds.

### Upgrade a setup you use

1. Note your selected global preset, artwork, effects, input and overlay port.
2. Run the installer over the installed edition, or extract the portable ZIP over the previous portable folder, keeping its marker and `Data`.
3. Compare your setup after reopening. Check for `Backups/Before-0.7.0.ltbackup` in the [profile folder](../README.md#backup-and-recovery). Reopen once more and check that the backup stays unchanged.

### Move a profile between editions

Use a disposable destination. Restoring replaces its app settings and client list, invalidates existing tokens and briefly disconnects its overlay.

1. Export a backup from the source edition and close it. In the destination, create a character or effect with the same name and different settings.
2. Open **Settings → Backups**. Choose **Restore backup** or **Import from folder**. Review the conflicts and cancel once. Your destination should be unchanged.
3. Repeat and choose **Keep both**. After restart, check that the imported global preset and hotkey point to the imported copy and the original still works. **Overwrite** instead updates the existing preset wherever it is used.
4. Check that capture, hotkeys and integrations are off. Verify the input before enabling capture. Imported clients need new tokens.

## Share feedback

[Open the beta feedback form](https://github.com/uptimeZERO/local-tuber/issues/new?template=beta-feedback.yml). Include the edition, version and a short description of what you tried. Issues are public. Keep backups, artwork, passwords, tokens and identifying details private. If you suspect data loss, close the app and preserve your files before trying another restore.
