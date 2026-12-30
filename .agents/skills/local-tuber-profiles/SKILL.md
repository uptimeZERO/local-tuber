---
name: local-tuber-profiles
description: Trace and test Local Tuber changes to saved settings, preset IDs, managed artwork, portable storage, upgrade snapshots or backup and restore. Use when data must survive a restart or move between profiles.
---

# Preserve Local Tuber profiles

## Trace a change through its lifetime

Start at `src-tauri/src/main.rs` for startup and shutdown. Follow the field from its Rust owner through load, validation, mutation, save and reopen. Check the matching TypeScript view and the backup manifest separately. A working UI can hide a missing save or restore path.

- Resolve storage through `profile.rs`. On Windows, `LocalTuber.portable` beside the executable selects the sibling `Data` directory and a separate credential service. An unwritable portable profile must fail visibly without falling back to installed data.
- `library.rs` owns `presets.json`, overlay port and app-wide detection thresholds. Globals reference shared character and effect IDs. The built-in Default effect uses `None`. Pixel is the default character. Keep display names out of identity comparisons except during explicit import matching.
- Check `audio.rs`, `control.rs` and `lifecycle.rs` for `audio.json`, `integrations.json` and `windows.json`. Preserve earlier formats with defaults or migration tests. Distinguish missing data, malformed data preserved as `.invalid`, and I/O errors. Never save defaults over an unreadable profile.

## Decide what crosses machines

Review `src-tauri/src/library/backup/` when changing persisted fields. Include portable user preferences explicitly. Keep secrets, token digests, window placement, WebView cache and temporary actions out of the archive. Restore capture, hotkeys and integrations disabled. Imported clients require new credentials.

- `archive.rs` and `mod.rs` handle both archive and folder inputs. Validate before applying. Use generated media filenames, constrain file sizes and types, and reuse identical content. Keep artwork referenced by other presets.
- `merge.rs` resolves characters and effects before globals, then hotkeys. Match trimmed names case-insensitively within type. Reuse identical matches. Overwrite retains destination IDs. Keep both allocates fresh IDs, reserves incoming names and fits the imported suffix within 48 characters. Resolve shortcut conflicts explicitly.
- `transaction.rs` handles upgrade backups and rollback. Snapshot once before an upgrade writes profile data. Keep manual imports distinct from upgrades. Check for stale previews before committing after shutdown flushes. Preserve the original profile on cancellation or failure.

## Verify the affected paths

Use temporary profiles and synthetic data. From `src-tauri`, run `cargo test --locked backup` and relevant owner tests. Add regression cases for the changed invariant. For example, import two same-named presets referenced by different globals, exercise both conflict choices, then reopen and verify IDs, artwork and bindings.

From the root, run `node tests/backup-smoke.mjs` after `npm run build` for the mocked review UI. For native changes, also exercise the affected file picker, restart or upgrade with a disposable package. Verify the other profile stays unchanged.
