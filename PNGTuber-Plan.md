# Local PNGTuber | Codex implementation plan

## Product brief

Build a desktop avatar for streams without a webcam. The streamer launches one installed app, selects an OBS microphone and two assets, then adds the supplied URL to an OBS Browser Source once. On subsequent streams, opening the app restores the last preset and connects to OBS automatically. The control panel must never appear on stream.

Target Windows, macOS and Linux. Use Tauri 2, React, TypeScript in strict mode, Vite, CSS Modules and Rust from the first commit. Use npm and Cargo for development. End users need no terminal, npm, separate server or cloud account. OBS Studio 28+ with WebSocket enabled is the audio source for v1.

**Scope boundary.** Finish the core release before considering Streamer.bot. Defer external commands, redeem handlers, additional expressions, direct microphone capture, face tracking, auto-updates and cloud sync. Keep settings and preview fully usable without OBS.

## Instructions for Codex

Inspect the repository and its AGENTS.md first. Preserve existing work. If empty, scaffold the Tauri React TypeScript template. Treat the user requirements above as fixed. The defaults below are implementation choices. Record significant changes in the README. Implement in order, keep each milestone runnable and tick off verified work. Report platform limitations and any manual checks still outstanding. Never report a mocked OBS run as a live test.

## Architecture

| Component | Responsibility |
| --- | --- |
| Tauri desktop window | Control panel, local settings, presets, audio meter, preview, troubleshooting and Copy OBS URL |
| Rust process | Own all durable state, OBS WebSocket connection, detection, asset imports, loopback server and lifecycle |
| Shared React Avatar component | Render the same assets, transitions and effects in preview and OBS from the same typed state |
| OBS page | A separate transparent Vite entry, with only the avatar and a read-only event stream |

Build two HTML entries, e.g. index.html and overlay.html. Keep the shared renderer independent of Tauri APIs. The desktop uses Tauri IPC for commands and events. The OBS page uses regular browser APIs. Build and bundle the overlay and its hashed dependencies with the app. Use a dedicated overlay output directory or an allowlist generated from the build manifest so the server cannot serve the panel. Include CSS, fonts and dynamically loaded chunks. Use the same server contract in development and production. Verify a clean release build early with Vite stopped.

Use a small async Rust HTTP server such as Axum on Tauri's async runtime. No Node sidecar. The Rust process must remain responsive while the panel is minimised. Keep the detection loop independent of React and webview timers.

### Local interface

- Default URL is http://127.0.0.1:17831/overlay. Bind IPv4 loopback only. Keep the port stable across restarts. If occupied, show a clear error and let the user retry or explicitly save a new port. Show the updated URL and explain when OBS needs updating.
- GET /overlay serves the transparent page. GET /static/... serves its bundled dependencies. GET /media/{id} serves only registered assets by opaque ID with correct MIME, HEAD and byte range support for video. Never accept a filesystem path.
- GET /events uses Server-Sent Events. Send a full snapshot immediately on connection and after each settings or speaking change. Use one bounded latest-state channel. A snapshot contains the speaking flag, public asset URLs, visual settings and a revision. Accept the first snapshot of each connection even if the process restarted. Send periodic keepalives.
- On lost connection, return to idle, reconnect automatically and refresh stale state. If OBS loaded the page before the server existed, there is no page to reconnect. Document OBS's Refresh browser source action for that case.
- The Tauri preview uses the same public snapshot via IPC and a desktop-specific asset URL resolver. Allow only imported media in the Tauri asset scope. Send meter samples separately to the panel. Do not send raw audio, credentials, device lists, local paths or debug details to OBS.
- Restrict HTTP Host to the expected loopback address and port. Deny foreign origins, prevent third-party framing and avoid wildcard CORS. Keep all mutations in Tauri IPC. Give the overlay no Tauri capabilities. Treat local media as accessible to other local processes.
- Use platform app-data paths. Copy imported assets into managed storage so moving originals cannot break a preset. Persist versioned settings atomically with recovery from corrupt files. Store the OBS password in the OS credential store. Offer session-only entry when secure storage is unavailable. Redact secrets from logs, errors and exports.

## Build order and acceptance gates

### 1. Prove the packaged overlay first

- [x] Set up Tauri, Vite, React, TypeScript, Rust, tests and Git hooks. Commit both lockfiles.
- [x] Start the server on app launch. Add a Copy OBS URL button and a visible server status.
- [x] Create two simple original placeholder images. Add a manual speaking toggle using the real snapshot pipeline. Keep manual testing clearly labelled and off on launch.
- [x] Build a native package on the development OS. Launch it from the desktop with the dev server stopped. Open the URL in an OBS Browser Source at 800 × 800. Toggle speaking and minimise the window.

**Pass when** both views change together, transparency works over gameplay, and there is no dependency on the repository, a terminal or a Vite server. Resolve asset paths and packaging issues before building the settings UI.

### 2. Connect OBS and detect speech

- [ ] Use a Rust OBS WebSocket v5 client. Verify its meter event support before committing to the library. Default to 127.0.0.1 port 4455 with configurable port and password. Add connect, disconnect, retry and distinct authentication errors.
- [ ] List audio inputs, including global Mic/Aux sources. Let the streamer select an isolated microphone. With Voicemeeter, select a mic-only bus. A mixed game and microphone bus will trigger the avatar during gameplay.
- [ ] Subscribe explicitly to InputVolumeMeters plus input mute and lifecycle events. Read initial mute state and refresh it on reconnect. Match by UUID where supported, with a name fallback. Handle rename, deletion, scene changes and absent samples. Never silently select another input.
- [ ] Inspect an actual meter payload. Verify the peak field against the OBS mixer. Take the loudest channel for the selected source only. Convert linear amplitude using 20 × log10(max(value, 0.000001)). Clamp the displayed floor to −120 dB. Reject non-finite input. Keep the chosen meter definition consistent for display and detection.
- [ ] Implement a pure detector with a monotonic clock and configurable bounds. Start speaking at or above −35 dB. While speaking, start a hold timer below −42 dB. Return to idle after 200 ms continuously below that level. Cancel the timer if the level recovers. Require the stop threshold to be lower than the start threshold. Start immediately by default.
- [ ] On mute, disconnection or source removal, clear timers and return to idle immediately. Add a watchdog for missing selected-source samples, initially 500 ms. Reconnect with capped backoff. Avoid repeated retries on invalid credentials. Restore the selected input after reconnect.
- [ ] Show a live dB meter with both thresholds marked, a speaking indicator and clear connection status. Keep raw meter updates out of the avatar render loop. Provide a preview-only test control that works offline. Remove the milestone 1 broadcast toggle before release.

**Pass when** normal speech activates the avatar, short pauses do not flicker, desktop audio alone cannot activate it, mute forces idle, and restarting OBS restores detection. Verify the meter with the user's actual filters and routing. Do not assume the meter reflects mute.

### 3. Build the panel, media library and presets

- [ ] Use one resizable window. Put connection status and Copy OBS URL at the top, a large checkerboard preview beside grouped controls, and the meter next to threshold controls. Provide keyboard access, numeric inputs alongside sliders, reset buttons and clear validation.
- [ ] Provide independent idle and speaking slots with native file pickers, thumbnails, replace and clear. Support PNG, animated GIF, WebP and muted looping WebM. Validate actual media and handle unsupported codecs or alpha explicitly. Test both the OS webview and OBS Chromium. If decoding fails, preserve the last working asset and show which renderer failed where detectable.
- [ ] Keep assets aligned using a shared transparent canvas, contain scaling and bottom-centre anchoring. Preload both states. Use muted autoplay, loop and playsInline for video. Never route media audio into OBS. Keep visual errors in the panel. Show idle when speaking media is missing, and transparency when neither is usable.
- [ ] Add named presets with create, duplicate, rename, switch and delete. Store assets, detector and effects per preset. Keep OBS connection, input selection and port global. Apply edits live, debounce disk writes and flush on exit. Restore the active preset. Avoid deleting media still referenced by another preset.

**Pass when** edited settings update the source without a refresh, closing and relaunching restores the same look, moving original files is harmless, and switching presets never flashes a white rectangle.

### 4. Add animation controls

| Group | Controls |
| --- | --- |
| Idle | Brightness, opacity, breathing, floating, rotation, speed and amplitude |
| Speaking | Brightness, scale, glow colour and intensity, shake intensity |
| Transition | Instant or crossfade, duration, optional bounce height and duration, optional squash and stretch |

- [ ] Start with idle brightness 70%, speaking brightness 100%, 100 ms fade and a subtle 250 ms bounce. Disable other effects initially. Keep controls independent and provide a disable-all-motion option.
- [ ] Use nested CSS transforms so breathing, positioning and bounce compose. Trigger bounce once per idle-to-speaking edge. Duplicate snapshots, settings edits and reconnects must not replay it. Use a stable canvas with padding for movement. Never remount media on each audio sample.
- [ ] Verify rapid speech, interrupted transitions, transparent video edges, different aspect ratios and two simultaneous OBS clients. Measure CPU and memory over a 30-minute session.

**Pass when** the same preset looks consistent in preview and OBS, and disabling effects leaves clean two-state switching.

### 5. Package and document

- [ ] Produce native release artifacts with a Windows, macOS and Linux CI matrix. Start with a Windows NSIS installer, macOS app in a DMG, and Linux deb plus AppImage where supported. Document architectures, Linux dependencies, executable permissions and any signing or notarisation limitations. Keep build secrets outside source control.
- [ ] Support launching from a normal desktop shortcut or app menu. Enforce a single instance and focus the existing window on a second launch. Minimise keeps streaming. Explicit Quit shuts down the server and OBS client. Warn before closing the last window while an overlay is connected. Avoid a mandatory system tray dependency.
- [ ] Include a quick start explaining OBS Tools → WebSocket Server Settings, source selection, calibration, adding a Browser Source by URL with Local file unchecked, and recovering from launch-order problems. Explain that the app must stay running. Never instruct streamers to capture the control window.
- [ ] Verify the installed build on each available OS with no development tools running. Record which environments need manual validation, especially transparent WebM playback and OS credential-store access.

## Engineering checks

Use Husky with lint-staged. Configure the npm prepare script to initialise Husky and have .husky/pre-commit run npm exec -- lint-staged. Use local pinned tools. Run overlapping fixers sequentially on staged files only.

| Staged files | Ordered commands |
| --- | --- |
| JS, JSX, TS, TSX, MJS, CJS, MTS, CTS | oxlint --fix then oxfmt --write |
| Supported CSS, HTML, JSON, Markdown and YAML | oxfmt --write |

Exclude generated bindings, bundles, binary media, target directories and lockfiles from these patterns. Use rustfmt and Clippy for Rust. Verify a partially staged file retains its unstaged changes and a remaining lint error blocks the commit. Keep CI independent of local hooks.

Provide npm scripts for dev, build, lint, format, format:check, typecheck, test, tauri:dev and tauri:build. Document their purpose. CI must run Oxlint, Oxfmt check, TypeScript checks, frontend tests, cargo fmt --check, Clippy, Rust tests and the production build. Use the correct Cargo working directory.

### Required automated tests

- Rust detector with fake time. Cover exact thresholds, a 199 ms pause, a 200 ms pause, recovery, silence, stereo peaks, mute, stale samples and source changes.
- Mock OBS v5. Cover authentication failure, opt-in meter subscription, input discovery, reconnect, lost events and unrelated audio. Keep a redacted sample payload as a fixture.
- HTTP integration. Cover transparent page delivery, valid and unknown assets, media byte ranges, path traversal rejection, invalid Host, no credentials in public state, initial snapshot and reconnect.
- React and browser tests. Cover preview isolation, preset restoration, asset errors, animation edge triggering and overlay rendering without Tauri globals. Use Vitest and a browser smoke test against built assets.

## Release definition

Install → launch → select microphone → choose two assets → copy URL → add OBS source → speak. Restart both apps. The same URL and settings must still work. No terminal, webcam, additional mic permission, hosted service or Streamer.bot dependency is required. Report the package locations, tests run, known limitations and remaining platform checks.

## Stretch goal only

After v1 acceptance, consider a separately enabled, authenticated local control API for Streamer.bot expression overrides, effect timers and preset changes. Leave it out of v1. Reuse the central state owner when the time comes.

## Reference docs

- [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and [distribution](https://v2.tauri.app/distribute/)
- [Vite production builds and multiple HTML entries](https://vite.dev/guide/build.html)
- [OBS remote control setup](https://obsproject.com/kb/remote-control-guide) and [OBS WebSocket v5 protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md#inputvolumemeters)
- [Husky setup](https://typicode.github.io/husky/get-started.html), [lint-staged](https://github.com/lint-staged/lint-staged), [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) and [Oxfmt](https://oxc.rs/docs/guide/usage/formatter.html)
