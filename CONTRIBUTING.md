# Developing Local Tuber

Use Node 24 with npm, Rust stable with rustfmt and Clippy, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). On Windows use the MSVC toolchain, C++ build tools and WebView2. Run `npm ci` in the repository root. It installs the pinned tools and initialises Husky.

| Command                                  | Purpose                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run tauri:dev`                      | Build the overlay and start the native app with the Vite panel                        |
| `npm run dev`                            | Build the overlay and serve the panel for development. Desktop commands require Tauri |
| `npm run overlay`                        | Rebuild the standalone OBS entry before compiling Rust                                |
| `npm run build`                          | Type-check and build both frontend entries                                            |
| `npm run tauri:build`                    | Build the native executable and packages for the current OS                           |
| `npm run lint`, `npm run typecheck`      | Run Oxlint and strict TypeScript checks                                               |
| `npm run format`, `npm run format:check` | Apply or verify Oxfmt formatting                                                      |
| `npm test`                               | Run Vitest                                                                            |
| `node tests/smoke.mjs`                   | Check the running overlay in headless Edge                                            |

After `npm run build`, run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` and `cargo test --locked` inside `src-tauri`. Restart the native app after overlay edits to embed the new bundle. Close installed instances before starting a development build. The single-instance plugin focuses an existing window.

Rust embeds only `overlay-dist` for HTTP delivery. The separate desktop bundle uses Tauri IPC. Both views import the same renderer and two original SVGs. The read-only event stream sends the speaking flag, public artwork references and revision. The desktop resolves imported media through its scoped asset protocol. The browser source uses `/media/{id}` with HEAD and byte-range support. The server binds IPv4 loopback and checks Host and Origin. Other local processes can read the overlay.

## Native packages

Run `npm run tauri:build` on the target OS. Tauri merges the matching `src-tauri/tauri.<platform>.conf.json` with the shared configuration. The default output root is `src-tauri/target/release/bundle/`.

| Runner         | Architecture  | Package                               |
| -------------- | ------------- | ------------------------------------- |
| Windows        | x64           | `nsis/*-setup.exe`                    |
| macOS 15       | Apple Silicon | `dmg/*.dmg`                           |
| macOS 15 Intel | x64           | `dmg/*.dmg`                           |
| Ubuntu 24.04   | x64           | `deb/*.deb` and `appimage/*.AppImage` |

The **Checks** workflow runs on pushes, pull requests and manual dispatch. Under **Artifacts**, choose the Windows installer or portable ZIP, the Debian or AppImage ZIP, or the disk image ZIP for your Mac architecture. Each download includes its own notices. [Check the hashes](docs/release.md#verify-the-download) before extracting. Windows uses `SHA256SUMS`. Mac and Linux checksum filenames include the platform and architecture. Checks has read-only repository access and retains test artifacts for 14 days.

### Windows

For a real portable upgrade check, pass `-PreviousZip` to `./tests/portable-smoke.ps1` with a trusted, verified older Local Tuber portable ZIP. The test runs both executables. Without this option it simulates a previous profile version using the current executable.

The installer uses NSIS and the app uses WebView2. After `npm run tauri:build`, run `./scripts/package-windows.ps1` in PowerShell to stage the unsigned installer ZIP, portable ZIP and SHA-256 manifest in `src-tauri/target/release/bundle/windows`. Close Local Tuber and run `./tests/portable-smoke.ps1` to check the extracted ZIP. CI stages both production downloads before compiling the separate smoke executable with debugging enabled. SignPath is a post-1.0 goal.

### macOS

Install Xcode and its command line tools. Build on the matching architecture. The configured deployment target is macOS 11. Verify the oldest supported OS separately before claiming compatibility. CI mounts each disk image read-only, checks its executable architecture and microphone permission description, then verifies the ad hoc signature. To test, copy Local Tuber to Applications and grant microphone access when using direct capture.

CI uses `APPLE_SIGNING_IDENTITY=-` for ad hoc signing. Gatekeeper may block downloaded previews. For distribution outside the App Store, use [Developer ID signing and notarisation](https://v2.tauri.app/distribute/sign/macos/) in a protected release job, staple the ticket and verify the downloaded image on a clean Mac. Keep certificate material and credentials in a protected secret store. Never expose them to pull request builds.

### Linux

The **Install native dependencies** step in [Checks](.github/workflows/checks.yml) lists the Ubuntu build packages. WebKitGTK 4.1 renders the desktop panel, ALSA handles capture, and saved OBS passwords require a running Secret Service on the session bus. GStreamer provides video playback. The [AppImage configuration](https://v2.tauri.app/distribute/appimage/) includes the media framework. Build on the oldest distribution you intend to support and test codec support there.

CI extracts both packages and checks executable permissions. Install the Debian package with the system package manager to resolve dependencies. For AppImage, install FUSE 2 compatibility support (`libfuse2t64` on Ubuntu 24.04) and enable **Allow executing file as program** in file properties after extracting the ZIP. Alternatively, run `chmod +x ./*.AppImage` in the extracted artifact directory. Test global shortcuts under the intended display server.

### Before promoting a build

Follow the [release checklist](docs/release.md) and review the [preview notes](CHANGELOG.md). The native build runs `node scripts/notices.mjs` to generate `src-tauri/notices/THIRD-PARTY.txt` for the target. The script reads Cargo metadata and the installed npm production packages. For crates without a licence file in the archive, `scripts/licences` contains upstream texts with revision URLs. Revisit these files when updating dependencies. Review the flagged objc2 SDK terms on macOS and the actual libraries bundled into each Linux AppImage.

On a clean machine, launch from the desktop without a development server. Check direct capture, OBS audio, a transparent WebM, the overlay URL, a hotkey and saved settings after restart. Verify the installed build with the release checklist in [the roadmap](PNGTuber-Plan.md). Record the OS, architecture and any limitations.

## Audio

A dedicated Rust worker owns one active input. CPAL reduces each input buffer to a timestamped peak before passing it through a bounded queue. The OBS v5 client uses the second element of each channel in `inputLevelsMul`, the peak after mixer gain. Both paths drive the same monotonic detector. The desktop reads the current level independently of avatar changes. Settings live in `audio.json` under the platform app data directory. Opt-in password storage uses the OS keychain.

## Media and presets

The Rust library stores presets and the global overlay port in `presets.json` beside `audio.json`. Version 2 stores global presets as pairs of character and effect IDs, with one app-wide set of detection thresholds. Version 1 files load with one global preset per character and use the active character’s thresholds. Migration stays in memory until the next save. Writes are debounced for 250 ms, use atomic replacement and flush on exit. Imports are copied to the managed `media` directory, validated and decoded in the desktop preview before a slot changes. The shared renderer keeps the previous pose mounted until the replacement loads.

The browser smoke test expects a fresh profile with the built-in cat. Set `TUBER_OVERLAY_PORT` to test a nondefault port. The test also replays simulated speech against the built overlay to check media continuity, transitions, reconnects and motion cancellation.

## Effects

`src/effects.json` defines the protected Default settings for both Rust and TypeScript. A null effect ID selects Default. Idle and Active each store an ordered list of effects with unique kinds. On load, the Rust deserializer converts older fixed controls into rows and transfers movement speed to each configured loop. A phase is a percentage of a cycle and has no mic input. Both transition states retain the existing fixed controls. Keep Rust validation, the editor ranges and the renderer limits consistent when adding controls.

Rust converts input peaks to an integer from 0 to 100 when a preset uses mic influence. Speaking edges and settings changes increment the revision and publish complete snapshots. Between revisions, the server sends only changed levels in named `drive` events, normally at most once every 30 ms. Each new connection starts with a complete snapshot. The desktop receives the same speaking flag and level via `effect-frame`. Both renderers update CSS properties without rerendering media on each sample. The preview test has its own signal and never writes to the server.

## Integration checks

The default Rust suite uses synthetic samples and a local mock OBS server. Run the opt-in checks individually from `src-tauri`.

- `cargo test live_input -- --ignored` opens a single input matching `TUBER_INPUT` for one second. Choose a unique device name and obtain permission before running.
- `cargo test live_obs -- --ignored` expects a dedicated OBS instance with an input named Signal at a 0.125 output peak. Set `TUBER_PORT` and `TUBER_PASSWORD` for the test process only.
- `cargo test native_credential_round_trip -- --ignored` needs an unlocked credential store. It writes, reads and deletes a generated value under a unique test service and account. It also checks that the entry is gone.

For preview isolation and effect drawer checks, launch a dedicated Windows test build with WebView2's local debugging port set to 19238 and capture stopped. Run `node tests/panel-smoke.mjs` from the repository root. The suite creates temporary global, character and effect presets and checks that cancellation preserves them before confirming deletion. Set `TUBER_OVERLAY_PORT` if this test instance uses a different port. Close the test instance afterwards.

### Performance and stability on Windows

Use a disposable **release** build. The installed app should keep its regular profile and can keep serving port 17831. Leave ports 17832, 17865 and 19238 free. In PowerShell from the repository root, build the isolated executable with these settings.

```powershell
$dir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
$windows = (Get-Content -Raw src-tauri/tauri.conf.json | ConvertFrom-Json).app.windows
$windows[0] | Add-Member -NotePropertyName additionalBrowserArgs -NotePropertyValue '--remote-debugging-port=19238 --remote-debugging-address=127.0.0.1'
$config = Join-Path $dir 'test.json'
@{ identifier = 'app.localtuber.qa065'; app = @{ windows = $windows } } |
  ConvertTo-Json -Depth 32 | Set-Content $config -Encoding ascii
npm run tauri:build -- --no-bundle --config "$config"
if ($LASTEXITCODE) { throw 'Test build failed' }
$env:TUBER_TEST_EXE = Join-Path $dir 'local-tuber.exe'
$env:TUBER_OVERLAY_PORT = '17865'
Copy-Item src-tauri/target/release/local-tuber.exe $env:TUBER_TEST_EXE
Start-Process -FilePath $env:TUBER_TEST_EXE -WindowStyle Hidden
```

In the test window, use port recovery to save 17865, dismiss the guide, keep Pixel and Default effects, stop capture and minimise the window. Use a fresh test profile without integration clients. Keep compilation and streaming software idle while measuring. Never distribute the debug-enabled executable.

- Run `node tests/performance.mjs --baseline` for a comparison without capture. The test measures idle costs and four bursts of 1,000 temporary actions with three subscribers.
- For a full run, set `$env:TUBER_TEST_INPUT` to the exact name of a permitted input and run `node tests/performance.mjs`. After the baseline it reads input levels for 30 minutes, connects two 800 × 800 Edge overlays, reloads one each minute and sends 240 temporary actions every 30 seconds. Continuous breathing and floating start at six minutes. The test reports timing and resource use without saving audio, levels or tokens.

CPU is summed process time as a percentage of one logical core. Private memory covers the desktop and the WebView2 processes present at the start of measurement. Keep Settings open throughout. Browser sources and test tools are excluded. Meter intervals measure event delivery, not acoustic latency. Check that capture and integrations are off before closing the test app, especially after an interrupted run.

For installed checks, close the test build and install the standard package. Run `node tests/smoke.mjs` against its overlay with `TUBER_OVERLAY_PORT` set to the installed port. The suite checks the clear corners and opaque centre of `tests/alpha.webm`, a generated 64 × 64 VP9 animation. Also check playback in each target desktop webview and streaming app.
