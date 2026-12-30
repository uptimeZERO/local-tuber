---
name: local-tuber-windows-build
description: Prepare or verify Local Tuber Windows installer and portable builds, isolate WebView2 smoke tests and diagnose packaging failures in GitHub Actions. Use for Windows release work and packaged desktop testing.
---

# Build and verify Local Tuber on Windows

Use [CONTRIBUTING.md](../../../CONTRIBUTING.md) for prerequisites and the isolated build example. Follow [.github/workflows/checks.yml](../../../.github/workflows/checks.yml) for current commands and [docs/release.md](../../../docs/release.md) for publication checks.

## Protect the production downloads

1. For an agreed version change, check the root package entries in `package.json` and `package-lock.json`, the `local-tuber` package in `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`. Match package names when editing lockfiles. Unrelated dependencies can have the same version. Check the README badge, filenames and changelog.
2. From the root, run `npm run tauri:build` with production configuration. Check the generated third-party notices. Immediately run `./scripts/package-windows.ps1` in PowerShell. This stages separate unsigned installer and portable ZIPs with hashes in `src-tauri/target/release/bundle/windows/`. Keep each ZIP intact when passing it between workflows.
3. Verify the staged hashes and run `./tests/portable-smoke.ps1` with Local Tuber closed. The script extracts the ZIP, opens a fresh profile, moves it and simulates an upgrade. It checks the upgrade backup and installed JSON files. A genuine previous-version upgrade is a separate check.
4. Stage both downloads before compiling the unbundled smoke executable. That build overwrites `src-tauri/target/release/local-tuber.exe` and enables remote debugging. If build provenance is uncertain, rebuild both production downloads. Never package the smoke executable or a working profile.

## Isolate desktop smoke tests

- The installed app and a second copy can share single-instance handling. Check the process path and profile before driving the UI. Use a fresh test identifier or a disposable portable folder. Changing working directory alone gives no isolation.
- `tests/microphone-smoke.mjs` and `tests/backup-smoke.mjs` use mocked desktop calls. `tests/smoke.mjs` needs a running overlay. `tests/panel-smoke.mjs` and `tests/control-smoke.mjs` mutate real state. Use the latter two only against the isolated test app with capture stopped and no clients. Keep the control test’s CLI path pointed at that build.
- For startup failures, distinguish an exited process, overlay readiness on the configured port (default 17831), and the main WebView target on the test-only loopback port 19238. Use the workflow’s bounded readiness checks. A working overlay alone does not establish that the desktop is ready.
- Close test instances and keep debugging flags out of the normal launch environment. If updating an authorised installation, preserve the profile and verify its settings, version and overlay after reopening. Report which checks used a real package and which used mocks.
