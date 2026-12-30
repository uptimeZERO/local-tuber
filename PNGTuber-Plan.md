# Local Tuber | Roadmap and development status

## Product brief

Build a desktop avatar for streams without a webcam. The streamer launches one installed app, selects an audio input and two assets, then adds the overlay URL to a browser source in their streaming software. On subsequent streams, opening the app restores the last preset and resumes the selected audio mode automatically. The control panel must never appear on stream.

Target Windows, macOS and Linux. Use Tauri 2, React, TypeScript in strict mode, Vite, CSS Modules and Rust from the first commit. Use npm and Cargo for development. End users need no terminal, npm, separate server or cloud account. Direct microphone capture through Rust is the default. OBS Studio 28+ with WebSocket enabled is required only for the optional OBS audio mode.

**Scope boundary.** Follow the core avatar and animation work with optional local integrations in milestone 5, then release in milestone 6. Keep settings and preview fully usable without OBS or integrations. Expressions are character presets with their own Idle and Speaking artwork. Leave redeem handling to automation tools. Defer face tracking, auto-updates and cloud sync.

## Working on the project

See [AGENTS.md](AGENTS.md) for shared agent instructions and [CONTRIBUTING.md](CONTRIBUTING.md) for development setup. Keep each milestone runnable. The checklist under “Build order and acceptance gates” tracks progress and outstanding verification.

## Architecture

| Component | Responsibility |
| --- | --- |
| Tauri desktop window | Control panel, local settings, presets, audio meter, preview, troubleshooting and Copy overlay URL |
| Rust process | Own all durable state, native microphone capture, optional OBS WebSocket connection, detection, asset imports, loopback server and lifecycle |
| Shared React Avatar component | Render the same assets, transitions and effects in preview and OBS from the same typed state |
| Browser overlay | A separate transparent Vite entry, with only the avatar and a read-only event stream |

Build two HTML entries, e.g. index.html and overlay.html. Keep the shared renderer independent of Tauri APIs. The desktop uses Tauri IPC for commands and events. The overlay uses regular browser APIs. Build and bundle the overlay and its hashed dependencies with the app. Use a dedicated overlay output directory or an allowlist generated from the build manifest so the server cannot serve the panel. Include CSS, fonts and dynamically loaded chunks. Use the same server contract in development and production. Verify a clean release build early with Vite stopped.

Use a small async Rust HTTP server such as Axum on Tauri's async runtime. No Node sidecar. The Rust process must remain responsive while the panel is minimised. Keep the detection loop independent of React and webview timers.

### Local interface

- Default URL is http://127.0.0.1:17831/overlay. Bind IPv4 loopback only. Keep the port stable across restarts. If occupied, show a clear error and let the user retry or explicitly save a new port. Show the updated URL and explain when OBS needs updating.
- GET /overlay serves the transparent page. GET /static/... serves its bundled dependencies. GET /media/{id} serves only registered assets by opaque ID with correct MIME, HEAD and byte range support for video. Never accept a filesystem path.
- GET /events uses Server-Sent Events. Send a full snapshot immediately on connection and after each settings or speaking change. Use one bounded latest-state channel. A snapshot contains the speaking flag, public asset URLs, visual settings and a revision. Accept the first snapshot of each connection even if the process restarted. Send periodic keepalives.
- On lost connection, return to idle, reconnect automatically and refresh stale state. If OBS loaded the page before the server existed, there is no page to reconnect. Document OBS's Refresh browser source action for that case.
- The Tauri preview uses the same public snapshot via IPC and a desktop-specific asset URL resolver. Allow only imported media in the Tauri asset scope. Send meter samples separately to the panel. Do not send raw audio, credentials, device lists, local paths or debug details to the overlay.
- Restrict HTTP Host to the expected loopback address and port. Deny foreign origins, prevent third-party framing and avoid wildcard CORS. Keep all mutations in Tauri IPC. Give the overlay no Tauri capabilities. Treat local media as accessible to other local processes.
- Use platform app-data paths. Copy imported assets into managed storage so moving originals cannot break a preset. Persist versioned settings atomically with recovery from corrupt files. Store the OBS password in the OS credential store. Offer session-only entry when secure storage is unavailable. Redact secrets from logs, errors and exports.

## Build order and acceptance gates

### 1. Prove the packaged overlay first

- [x] Set up Tauri, Vite, React, TypeScript, Rust, tests and Git hooks. Commit both lockfiles.
- [x] Start the server on app launch. Add a Copy OBS URL button and a visible server status.
- [x] Create two simple original placeholder images. Add a manual speaking toggle using the real snapshot pipeline. Keep manual testing clearly labelled and off on launch.
- [x] Build a native package on the development OS. Launch it from the desktop with the dev server stopped. Open the URL in an OBS Browser Source at 800 × 800. Toggle speaking and minimise the window.

**Pass when** both views change together, transparency works over gameplay, and there is no dependency on the repository, a terminal or a Vite server. Resolve asset paths and packaging issues before building the settings UI.

### 2. Detect speech from a microphone or OBS

#### Audio selection and native microphone capture

- [x] Offer Direct microphone (default) and OBS WebSocket. Run one source at a time. Stop the previous source, reset to idle and discard late samples on a switch. Keep each mode's selection separate. Never fall back to a different input or mode without user action.
- [x] Use Rust and `cpal` to list physical and virtual input devices. Start capture only after the user enables it. Remember that choice and the selected device across launches. Keep capture independent of the WebView and OBS. Request OS microphone access only for direct capture.
- [x] Convert supported sample formats to normalised amplitudes. Collect the largest absolute sample across channels in short windows. Keep the audio callback non-blocking and send only timestamped levels to the shared detector. Never record, log or transmit raw audio.
- [x] Show capture status, a local mute switch and a stop control that releases the device. Explain that muting in OBS does not mute direct detection. Handle denied permission, unavailable devices and unplugging with an idle avatar and actionable retry instructions.

#### Optional OBS WebSocket input

- [x] Use a Rust OBS WebSocket v5 client. Verify its meter event support before committing to the library. Default to 127.0.0.1 port 4455 with configurable port and password. Add connect, disconnect, retry and distinct authentication errors.
- [x] List audio inputs, including global Mic/Aux sources. Let the streamer select an isolated microphone. With Voicemeeter, select a mic-only bus. A mixed game and microphone bus will trigger the avatar during gameplay.
- [x] Subscribe explicitly to InputVolumeMeters plus input mute and lifecycle events. Read initial mute state and refresh it on reconnect. Match by UUID where supported, with a name fallback. Handle rename, deletion, scene changes and absent samples. Never silently select another input.
- [x] Inspect an actual meter payload. Verify the peak field against the OBS mixer. Take the loudest channel for the selected source only.

#### Shared meter and speech detector

- [x] Convert linear amplitude using 20 × log10(max(value, 0.000001)). Clamp the displayed floor to −120 dB. Reject non-finite input. Keep the chosen meter definition consistent for display and detection.
- [x] Implement a pure detector with a monotonic clock and configurable bounds. Start speaking at or above −35 dB. While speaking, start a hold timer below −42 dB. Return to idle after 200 ms continuously below that level. Cancel the timer if the level recovers. Require the stop threshold to be lower than the start threshold. Start immediately by default.
- [x] On mute, disconnection or source removal, clear timers and return to idle immediately. Add a watchdog for missing selected-source samples, initially 500 ms. For OBS, reconnect with capped backoff. Avoid repeated retries on invalid credentials. Restore the selected input after reconnect.
- [x] Show a live dB meter with both thresholds marked, a speaking indicator and clear connection status. Keep raw meter updates out of the avatar render loop. Provide a preview-only test control that works offline. Remove the milestone 1 broadcast toggle before release.

**Pass when** both modes work independently, normal speech activates the avatar, short pauses do not flicker, desktop audio alone cannot activate it, mute forces idle, and restarting OBS restores detection. Test direct capture with OBS closed and the app minimised. Verify permission denial, input removal, local mute and switching modes. Verify the OBS meter with the user’s actual filters and routing. Do not assume the meter reflects mute.

**Windows validation, 0.2.0.** Live capture from VoiceMeeter Out B1 returned 100 peak windows in one second. The desktop controls started, muted and stopped capture without changing mixer settings. An isolated OBS instance supplied a calibrated signal. A 0.25 input peak with mixer gain 0.5 produced a 0.125 output peak (−18.06 dB). The desktop followed OBS mute and recovered after an OBS restart. The preview test left the public revision unchanged.

**Remaining acceptance checks.** Confirm real speech, game isolation and thresholds with the streamer's filters and routing. Test with OBS closed and Local Tuber minimised. Permission denial and device loss have synthetic coverage. Verify physical unplugging, OS permission prompts and credential storage on each target OS.

### 3. Build the panel, media library and presets

- [x] Use one resizable window. Put connection status and Copy overlay URL at the top, a large checkerboard preview beside grouped controls, and the meter next to threshold controls. Provide keyboard access, numeric inputs alongside sliders, reset buttons and clear validation.
- [x] Provide independent idle and speaking slots with native file pickers, thumbnails, replace and clear. Support PNG, animated GIF, WebP and muted looping WebM. Validate actual media and handle unsupported codecs or alpha explicitly. Test both the OS webview and OBS Chromium. If decoding fails, preserve the last working asset and show which renderer failed where detectable.
- [x] Keep assets aligned using a shared transparent canvas, contain scaling and bottom-centre anchoring. Preload both states. Use muted autoplay, loop and playsInline for video. Never route media audio into OBS. Keep visual errors in the panel. Show idle when speaking media is missing, and transparency when neither is usable.
- [x] Add named presets with create, duplicate, rename, switch and delete. Store assets, detector and effects per preset. Keep the active audio mode, direct capture preference, device selection, OBS connection and input, and overlay port global. Apply edits live, debounce disk writes and flush on exit. Restore the active preset. Avoid deleting media still referenced by another preset.

**Pass when** edited settings update the source without a refresh, closing and relaunching restores the same look, moving original files is harmless, and switching presets never flashes a white rectangle.

**Windows verification, 0.3.0.** Used the native picker for PNG, animated GIF, animated WebP and transparent VP9 WebM. A malformed PNG left the current pose intact. Verified transparent video over a coloured layer in isolated OBS, live switching, shared artwork, threshold isolation and restoration after moving originals. Verified port conflict recovery and a partial video response. Additional effects belong to milestone 4. macOS and Linux playback and transparent video on other streaming clients remain unverified.

### 4. Add animation controls

| Group | Controls |
| --- | --- |
| Idle | Brightness, opacity, breathing, floating, rotation, speed and amplitude |
| Speaking | Brightness, scale, glow colour and intensity, shake intensity |
| Transition | Instant or crossfade, duration, optional bounce height and duration, optional squash and stretch |

- [x] Start with idle brightness 70%, speaking brightness 100%, 100 ms fade and a subtle 250 ms bounce. Disable other effects initially. Keep controls independent and provide a disable-all-motion option.
- [x] Use nested CSS transforms so breathing, positioning and bounce compose. Trigger bounce once per idle-to-speaking edge. Duplicate snapshots, settings edits and reconnects must not replay it. Use a stable canvas with padding for movement. Never remount media on each audio sample.
- [x] Give Idle, Active and both transition directions their own controls. Protect Default, create a custom effect preset on first edit and let characters share effect presets. Provide per-control mic influence, calibration and a preview-only simulated level.
- [x] Verify rapid speech, interrupted transitions, transparent video edges, different aspect ratios and two simultaneous OBS clients. Measure CPU and memory over a 30-minute session.

**Pass when** the same preset looks consistent in preview and OBS, and disabling effects leaves clean two-state switching.

**Windows verification, 0.4.0.** The desktop preview produced 20%, 30% and 40% shake at simulated levels of 0%, 50% and 100%. Simulated OBS meter events passed through Rust to the preview and public stream. Edge checks covered interrupted transitions, duplicate snapshots, reconnects, disabling motion mid-fade and keeping media mounted. The installed app reopened with capture active and unchanged audio and preset file hashes.

The 30-minute rendering test used two 800 × 800 browser sources in portable OBS with synthetic speech, a wide transparent VP9 WebM and the built-in speaking pose. Both clients were connected at all 61 samples. OBS and browser subprocesses used 386.6 CPU seconds over 1,803 seconds (0.21 cores on average). Their summed working sets averaged 658 MiB and peaked at 673 MiB, including shared pages. This measured the development renderer with simulated snapshots, before the final motion cancellation and event delivery changes. It excludes desktop capture and encoding.

### 5. Integrations, automation and hotkeys

- [x] **0.5.0** Share Rust preset selection and timed actions across the desktop preview and overlay. Resolve stable IDs against the live library. Keep temporary overrides and the action queue out of saved presets. Merge Idle and Active drawers by kind, overriding matches and adding missing effects. Offer Replace all effects. Queue by default with per-action interrupt and pause/resume options. Add a gear in the header for settings, manual triggers, active and waiting actions, and cancellation.
- [x] **0.5.1** Move action controls and the queue from Settings into a yellow Actions tab beside Audio and Effects. Use a single scrolling area and link the preview countdown to the queue.
- [x] **0.5.2** Keep the queue heading stationary and animate queue entries and exits. Respect reduced motion, including preference changes during an exit.
- [x] **0.5.3** Inset dropdown arrows and show Pixel during desktop startup with a dark native background and reduced-motion support.
- [x] **0.5.4** Add opt-in global hotkeys for global, character and effect presets in a separate Settings window opened from the header. Support Press, Hold, Timed and Toggle. Hold and Toggle pause the running action by default with a per-hotkey option to discard it. Handle conflicts, key repeat, deletion and focus changes.
- [x] **0.5.5** Add opt-in authenticated loopback control and local executable commands. Expose selection, temporary actions, cancellation, lists and status. Publish events for speech, preset changes, action completion, mute and connection loss. Keep overlay access read-only. Use per-client revocable credentials, explicit permission to mute or unmute active direct capture and no raw audio, arbitrary files or shell access. Do not accept preset creation or editing from general integrations.
- [x] **0.5.6** Add a settings action builder with test and copy controls, Streamer.bot instructions and generic examples. Verify another automation client. No focus stealing, cloud accounts or third-party credentials required.
- [x] **0.5.7 · Integration verification and performance.** Finish Milestone 5 with the existing hotkeys, CLI, HTTP API, event stream and action builder.
  - [x] Verify a live Streamer.bot trigger while minimised and check that Local Tuber leaves focus with the foreground app. Verify permitted mute and unmute during direct capture without changing mixer settings.
  - [x] Mix hotkeys, manual actions and automation. Check queue, pause, interrupt, cancellation and restoration after changing the saved selection mid-action.
  - [x] Exercise restarts, event reconnection and status recovery, invalid credentials, revocation during an active stream and disabling integrations with clients connected.
  - [x] Compare CPU, memory, command latency and microphone responsiveness with integrations off, idle and under bursts of actions. Record the environment and results.
  - [x] Document tested clients, recovery steps and remaining limitations. Confirm integrations stay disabled on a fresh install.

**Pass when** actions work while minimised, the preview agrees with the overlay, temporary changes restore the latest saved selection, and integrations can be disabled without interrupting normal use.

**Windows verification, 0.5.0.** The isolated desktop build exercised merge, replacement, skip, pause, timed resume and cancellation against the overlay feed. Two queued actions advanced while minimised with an unchanged preset file. Rust tests covered matching glow, added shake, preserved breathing, interruption, deleted targets and edits during an override. This stage exposes only desktop controls. Third-party integrations and other platforms remain unverified.

**Windows verification, 0.5.4.** With both QA windows minimised, simulated F23 input reached the native OS shortcut handler. The isolated overlay changed artwork for Press, Hold, Toggle and Timed. Verified restoration, discard, restart registration and an unavailable shortcut reserved by a second process. Rust tests cover duplicates, repeat suppression, pause and resume, preset renames and deletion. Physical keyboard layouts, macOS and Linux remain unverified.

**Windows verification, 0.5.5.** With a disposable profile and capture stopped, verified two independent clients, one-time token display, selection, timed completion, cancellation, CLI status, stream revocation and disable/re-enable. Rust tests cover digest persistence, invalid requests and idempotent local mute control. Live audio and third-party automation remain unverified for this step.

**Windows verification, 0.5.6.** The builder, copied executable arguments and Windows PowerShell HTTP automation queued the same effect with pause and replacement. Checked invalid durations, mute permissions, cancellation of a saved selection test, read-only status and reduced motion. Streamer.bot setup follows its Run a Program documentation. The live trigger check follows in 0.5.7.

**Windows verification, 0.5.7.** An isolated Streamer.bot 1.0.7 portable copy ran a single Started trigger using Run a Program with a disposable token and a five-second character override. The minimised QA window stayed out of the foreground. The overlay feed changed artwork and restored its original idle asset. Verified saved credentials after restart, active stream disconnection, status recovery and cancellation after re-enabling integrations. A Rust regression test mixes a held shortcut with desktop and API actions, interruption, release and a changed saved selection. Direct capture from Voicemeeter Out B1 passed local mute, repeated mute and unmute. No mixer changes, rewards or live service accounts were involved.

**Performance sample, 0.5.7.** Windows 11 Home, Ryzen 5 7600X, release builds with an isolated profile, native minimise at startup and WebView2 debugging. Measured Local Tuber and six WebView2 processes together. Each burst sent ten groups of 100 sequential temporary character requests, clearing each group, with three event subscribers and capture stopped. CPU is process CPU time divided by wall time in units of one logical core. Request times cover HTTP response, excluding rendering.

| Four bursts of 1,000 actions each | 0.5.6 | 0.5.7 |
| --- | --- | --- |
| CPU during bursts | 67–83% | 24–27% |
| Median request time | 0.31–0.35 ms | 0.27–0.31 ms |
| 95th percentile request time | 0.75–1.05 ms | 0.65–0.86 ms |
| Private memory after first and last recovery | 243 → 289 MiB | 221 → 228 MiB |

Desktop queue snapshots now combine updates within a 16 ms interval. The overlay and action handlers still process each change immediately. With integrations disabled and enabled but idle, CPU stayed below 0.2% in short samples and private memory was about 260 and 256 MiB respectively. These short runs cannot establish long-term memory stability.

With compilation stopped, median B1 desktop meter intervals were 20.1 ms with integrations disabled, idle and under four bursts of 60 actions. The corresponding 95th percentiles were 25.1, 24.7 and 20.9 ms. An earlier run during compilation reached 196 ms at the 95th percentile under load. These are event delivery intervals. End-to-end speech latency and sustained streaming under heavy CPU contention still need separate checks.

### 6. Prepare Local Tuber for 1.0

- [x] **0.6.0 — Application lifecycle and reliability.** Warn before quitting with a connected overlay. Restore and focus the main window on a second launch. Remember window size, position and maximisation, including display changes. Shut down capture, hotkeys, automation and overlay listeners cleanly. Recover from malformed settings, missing inputs and occupied ports.
- [ ] **0.6.1 — Cross-platform builds and packaging.** Build Windows NSIS, macOS DMG and Linux deb plus AppImage where supported in a CI matrix. Document architectures, executable permissions, dependencies, signing and notarisation. Keep secrets out of source control.
- [x] **0.6.2 — Onboarding and first run.** Guide a new user through artwork, microphone permissions, device choice, calibration and adding the URL as a browser source. Explain launch order, keeping the app running and optional OBS WebSocket audio. Leave Local file unchecked in OBS. Never direct users to capture the control window.
- [ ] **0.6.3–0.6.4 — Accessibility and final UI polish.** Check keyboard navigation, focus, screen-reader labels, contrast, high DPI, narrow layouts and reduced motion. Finalise Pixel, the app icon and installer presentation.
- [x] **0.6.5 — Windows performance and extended stability.** Exercise animation, capture, reconnects and integration load. Compare with 0.5.7 and verify the installed build, transparent WebM and native credential store.
- [ ] **Windows verification before 1.0.** Repeat the full Windows run with automatic preview suspension and investigate the meter timing difference under matched conditions. Keep macOS and Linux experimental with GitHub Actions build and package checks for now. Track hands-on checks separately from Windows release readiness.
- [x] **0.6.6 — Documentation and GitHub release preparation.** Refresh the [showcase and installation guide](README.md), separate the [automation reference](docs/automation.md), document recovery and prepare [release notes](CHANGELOG.md), licences, acknowledgements, checksums and a [release checklist](docs/release.md).
- [x] **0.6.7 — Windows portable edition and packaging.** Stage the unsigned NSIS installer and portable ZIP with licences, notices and SHA-256 hashes before the CI smoke build enables debugging. Verify extraction, profile isolation, relocation and updating on Windows x64.
- [x] **0.6.8 — Complete backups and migration.** Add Backup & Restore to Settings and a first-run import shortcut. Support moving between portable and installed editions in either direction.
- [ ] **0.7.0 — Public beta.** Gather feedback on both Windows packages, upgrades and restoring real profiles before the stable release.
- [ ] **1.0.0 — First stable release.** Verify both unsigned Windows downloads against the release definition below. Explain the unsigned publisher warning and checksum verification on the download page. Signing is deferred until after 1.0.

**0.7.0 beta candidate.** Built the unsigned Windows x64 installer and portable ZIP locally. Verified a real 0.6.8 upgrade in each edition, portable relocation, profile isolation, startup backups and unchanged installed settings. The installed overlay passed Edge smoke checks including transparent WebM playback. Audio response in the browser suite used simulated events. The [tester guide](docs/beta.md) covers setup, upgrades and moving an existing profile between editions.

**Beta downloads.** Checks and release preparation now offer separate portable and unsigned installer ZIPs for Windows. Linux Checks separates Debian and AppImage downloads. macOS keeps one disk image ZIP per architecture. Public release drafts remain Windows-only.

**Before completing the beta.** Wait for Checks on the reviewed default-branch commit, then run [Prepare Windows release](docs/release.md#prepare-a-windows-draft). Draft preparation has been tested offline with the Windows packages. Verify the first GitHub run and obtain approval before publishing the pre-release. Collect [feedback](.github/ISSUE_TEMPLATE/beta-feedback.yml) from testers of both editions, including restores with real artwork and hotkeys. Record regressions and retest fixes. Keep the accessibility, performance and platform checks above open until separately verified.

**Portable behaviour.** Extract the complete ZIP into a writable folder. The `LocalTuber.portable` marker selects a sibling `Data` folder for settings, presets, imported artwork and the WebView2 cache. The ZIP contains no user profile. An inaccessible data folder blocks startup with a message. Remembered OBS passwords use a separate Windows credential entry and stay on that PC. Close the app before moving it or switching editions.

**Backup & Restore (0.6.8).** Open Settings → Backups or choose Import settings in the setup guide. Confirming a restore restarts Local Tuber. The incoming client list replaces the existing list and each client needs a fresh token. Export the whole profile as a versioned `.ltbackup` ZIP with a manifest. Restore from that archive or a data folder the user selects. Use the same import flow for both, without scanning the computer or asking users to pick individual categories.

- Include artwork, all three preset libraries, active selections, audio input and detection settings, hotkeys, UI scale, overlay port and integration client names and permissions. Exclude OBS passwords, tokens and token digests, window positions and temporary actions. Validate devices and require explicit reactivation of capture, hotkeys and integrations. Require fresh credentials for imported connections.
- Preview the app-wide settings that will change and merge the preset libraries, preserving unrelated presets. Match trimmed names case-insensitively within each type. Reuse identical matches after resolving dependencies. Keep the built-in Default effect immutable.
- For each conflicting name, offer **Overwrite** or **Keep both**, with an optional choice to apply to remaining conflicts. Overwrite retains the destination ID and shows which existing globals and hotkeys will be affected. Keep both assigns a fresh ID and appends ` (imported)`, then ` (imported 2)` and so on. Shorten the base name as needed to fit 48 characters.
- Resolve characters and effects before globals, then map imported selections and hotkeys to the chosen IDs. Never overwrite by ID alone. Flag shortcut conflicts for explicit resolution before enabling bindings.
- Validate the archive, media and references before confirmation. Stage changes and roll back any failed write. Cancellation leaves the profile untouched. Retain automatic backups only for application upgrades, once per profile before the new version first modifies existing data. Keep manual export available anytime.

**0.6.6 release readiness.** Installed the unsigned Windows preview with settings preserved and verified the live overlay, bundled notices and extracted ZIP checksums. Cargo metadata and npm inventories cover Windows, Linux and both Mac architectures. Before promoting the experimental targets, review the 15 flagged objc2 workspace entries against the Apple SDK terms, inspect bundled Linux media libraries and verify installation, audio, transparent WebM, credentials and accessibility on those systems. Only Windows was installed locally. No tag or release has been published.

**0.6.5 Windows performance and stability.** Windows 11, Ryzen 5 7600X. The [test procedure](CONTRIBUTING.md#performance-and-stability-on-windows) uses a minimised release build with isolated settings, WebView2 debugging and Settings open. CPU covers Local Tuber and seven WebView2 processes in units of one logical core. The test driver and two 800 × 800 Edge browser sources are excluded. The separate NSIS upgrade preserved audio and preset files byte for byte. The installed app served the overlay with no debugging flags. A disposable Windows credential passed write, read, delete and absence checks.

- A 30-minute run with Voicemeeter Out B1 delivered 60 samples, 14,400 temporary character actions, 30 alternating overlay reloads and three continuously subscribed integration clients. Private memory at sample boundaries ranged from 231 to 298 MiB and ended at 258 MiB. Average CPU across all phases was 9.94% of one core. Longer sessions are still needed to assess gradual memory growth.
- Median desktop meter intervals were 20.2 ms both between and during bursts. The median of the per-window 95th percentiles was 30.0 and 29.9 ms respectively, slower than the 0.5.7 short tests (24.7 and 20.9 ms). These measure delivery cadence. End-to-end speech latency still needs hardware testing.
- The run started with default effects and added continuous mic-influenced breathing and floating after six minutes. WebView2 kept rendering while Windows reported minimisation. Toggling just the desktop avatar during the run gave median CPU of 15.32% with it rendered and 5.20% hidden, excluding switch intervals. These are diagnostic samples from before the fix. The updated build releases desktop preview media and thumbnails and unsubscribes the meters while minimised. Verified separately that live WebM transparency and animation continued, the preview resumed on restore and an open overlay reconnected after a server restart without refreshing.

**Repeat comparison with capture stopped.** Rebuilt 0.5.7 from `18806d4` and ran both builds with the same sampler, three event streams and four bursts of 1,000 requests. Process enumeration can take longer than a burst, so the sampler reuses handles and measures memory outside the burst. These sub-second CPU samples vary significantly and are not directly comparable with the historical percentages above.

| Windows, same sampler | 0.5.7 rerun | 0.6.5 |
| --- | --- | --- |
| Burst CPU, median (range) | 98% (67–129%) | 77% (71–145%) |
| Median request time | 0.243–0.310 ms | 0.221–0.301 ms |
| 95th percentile request time | 0.397–0.736 ms | 0.375–0.784 ms |
| Private memory after first and last recovery | 255 → 256 MiB | 242 → 243 MiB |

**0.6.4 desktop polish.** Guide controls pulse unless reduced motion is enabled. Display the installed version and project link in Settings. Restore the window before showing it and replace the overlay URL with recovery controls while the server is offline.

**0.6.3 desktop polish.** Main and Settings use fixed proportions, saved positions and a shared UI scale. This supersedes free resizing and maximisation in 0.6.0. Keep scrolling inside components, tab slides directional and guide targets visible. Keep the mic influence explanation in Effects. Continue the accessibility review with screen readers, contrast, mixed-DPI displays and installer presentation.

**0.6.2 Windows checks.** The inline guide opens on a fresh profile and stays closed after relaunch. The header help button reopens it. Tested both audio paths without connecting, simulated active and muted calibration prompts, keyboard navigation, motion changes and dismissal. Verify OS permission prompts and first use with real speech and a streaming app on each target system.

**0.6.1 packaging checks.** The Windows x64 NSIS upgrade preserved audio and presets. The installed overlay and installer checksum passed locally. The Checks workflow now targets Windows x64, macOS on Apple Silicon and Intel, and Ubuntu 24.04 x64. Each successful job uploads test packages and SHA-256 checksums. GitHub run #17 passed Windows, Linux and Intel Mac checks. Apple Silicon runner allocation failed before the job started. Keep the packaging gate open pending that check. Test installation and desktop launch separately on each platform before release.

**0.6.0 Windows checks.** An isolated build recovered four malformed files, reported a missing microphone without activating another device and retried an occupied overlay port. A second launch focused the minimised window. Both normal bounds and maximisation survived a restart. Closing with a live overlay allowed Escape or Quit, including with Settings open. Without an overlay the app closed directly. Monitor removal has unit coverage. Physical display changes, mixed DPI, live capture shutdown and other operating systems still need hands-on checks.

**Scope review.** Evaluate optional tray support, launch at login and privacy-preserving update notifications separately. Keep normal use independent of a tray, online service or mandatory update checks.

### After 1.0 · Windows code signing

- [ ] Revisit [SignPath Foundation eligibility](https://signpath.org/terms) once Local Tuber has a public release history and verifiable project reputation. Wait until the criteria are met before applying. Review MFA, contributor roles, build provenance and signing policy requirements then.
- [ ] If accepted, use a protected, manually approved release workflow. Sign and timestamp the production app before packaging both editions, sign the installer, verify the signatures and regenerate checksums from the final downloads. Explain that SignPath Foundation appears as the publisher.

### 2.0 vision · Local Tuber and Local Tuber Studio

Build a character once, use it live and make animated emotes from the same artwork. Keep the existing two-image workflow available. This suite is independent of MCP and outside the 1.0 scope.

**Proposed distribution.** Bundle two independently launchable apps in one installation. Local Tuber runs the live avatar, audio, overlay and automation. Local Tuber Studio owns the parts library, editor, private preview and export tools. Share Rust libraries for file handling and validation, plus frontend styles, components and the renderer. Each app must work with the other closed. Keep editor dependencies, unused artwork and export tools out of the streaming process.

**Performance is a release requirement.** Before extending the renderer, benchmark the 1.0 two-image workflow on reference hardware. Set budgets for startup, CPU, GPU, memory, frame time and speech response. Compare the same scenes with Studio closed, previewing and exporting. Include minimised windows, a connected browser source and a complex character. Keep static parts idle and measure the cost of each animation feature before expanding the library.

**Proposed Studio preview.** Use the live renderer in a private preview. Let users switch between Idle and Speaking, scrub through both transitions and simulate mic levels and gaze without accessing devices. Provide a loop that repeats the same speech and movement so edits are easy to compare. Opening a project, previewing or saving must never change a stream.

**Proposed effects workflow, pending review.** Keep animation of individual parts in the character. Reuse the existing four-state Effects editor in Studio for optional whole-character effects. Save a snapshot of the chosen effects in the project. Offer two import choices in Local Tuber.

- **Character only** adds a character preset and leaves the effects library alone.
- **Character with effects** also adds an editable effect preset and a global preset pairing the two. Preview the pairing before applying it. Keep existing presets and the current live selection intact. On reimport, offer to update the matching character while keeping locally edited effects.

Transfer artwork, animations and optional effects through the character file. Keep microphone selection, speech detection settings, hotkeys, credentials and tracking permissions local to each app.

**First prototype.** Rebuild Pixel from separate parts. Give the headset a recolourable band, attach it to the head and let the ears bounce independently. Switch the mouth on speech, follow a simulated pointer and play a short celebration at a chosen time. Compare the editor, browser overlay and exported frames before investing in a large art library.

#### Proposed build order

1. **Layered characters and portable projects.** Define a versioned Local Tuber character file containing a manifest, bundled artwork, a preview and animation data. Give parts stable IDs, a draw order, parent attachments and adjustable pivots. Moving the head should carry its hair, eyes and glasses with it. Keep personal settings such as device IDs, tracking permissions and display selection outside the file. Validate imports, limit resource use and reject scripts, external references and unsafe archive paths. Verify a project opens on another computer without its original source files.
2. **Character editor and parts library.** Offer original SVG heads, bodies, eyes, mouths, hairstyles, clothes and accessories. Support direct manipulation, numeric position, independent scale, rotation, layer ordering, hiding, locking and undo/redo. Expose named colour regions on built-in parts. Preview Idle and Speaking together and allow individual parts to change between poses. Document rights to reuse the bundled artwork in streams, shared projects and exported emotes.
3. **Per-part animation.** Add a timeline for keyframes, easing, loops and one-shot clips. Animate transforms, opacity, colours and artwork swaps. Let users preview at any time, adjust speed and phase, and optionally drive suitable parameters with speech. Share one animation evaluator across the editor, live overlay and offline export. Keep whole-character effects such as camera shake separate from local part motion. Make it possible to replay the same inputs at a fixed time and get the same pose.
4. **Optional mouse tracking.** Let the user select a display and calibrate a neutral point. Map pointer direction to bounded eye movement, head turns and subtle body drift. Add damping and delayed follow-through for hair, ears and accessories. Provide independent strength limits, a dead zone, mirroring, pause and return to neutral. Process coordinates locally and send only the derived pose values needed by the overlay. Never save pointer history. Stop sampling when disabled. Test mixed DPI, multiple displays and denied or unavailable global pointer access. Keep speech and animation usable without tracking.
5. **Animated emotes and export.** Provide reusable clips such as wave, laugh and celebrate. Bind them to roles such as head or hand so different characters can share a clip. Skip missing optional parts gracefully. Let users adjust framing, duration, loop, dimensions and frame rate, then preview at actual emote size. Render locally to GIF or transparent WebM with a file-size estimate and a preview of the encoded result. Explain GIF colour and transparency limits. Keep the editable project available for future changes.

**Privacy requirement.** Mouse tracking starts off in both apps. Require explicit consent in each app before reading the desktop pointer. Loading a character cannot enable tracking. Revoking access stops sampling immediately and returns the avatar to neutral.

**Stretch goal · Custom parts.** Let someone replace just the eyes with finished artwork in their preferred style. Offer position, scale, pivot, rotation including perspective tilt around the X and Y axes, animation and a simple brightness adjustment. Keep image editing and colour masks outside the initial scope. This is separate from existing whole-character artwork imports.

**Acceptance check.** With Local Tuber closed, create a character from built-in parts, test speech and gaze, then save and reopen it. With Studio closed, import it into Local Tuber and exercise existing effects and actions. Confirm that preview edits never leak onto a live overlay, tracking can be switched off immediately, attached parts stay aligned during speech and a shared clip works on two characters with different accessories. Export both formats and compare timing and framing with the preview. Verify the performance budgets.

**Open design choices.** Try a simple pose editor alongside the timeline before deciding how much complexity to show by default. Test whether gaze should follow the centre of a chosen display or a user-positioned avatar anchor. Decide whether exports need a way to record a live performance in addition to rendering authored clips.

### After 1.0 · Model Context Protocol (MCP)

Build an optional bundled stdio MCP server with generated client configuration. Start with read-only tools and evaluate live control separately. Only MCP clients may request a distinct permission for external preset creation and editing. Validate proposed changes in Rust and design approval and preview before enabling writes. Explain which data an AI client may share with its provider.

## Design guidance through 1.0

Apply these checks to relevant changes throughout the remaining milestones so an MCP adapter can reuse the same behaviour after release.

- Keep preset validation, action execution and permission checks in reusable Rust code. Keep HTTP, CLI and desktop-specific parsing and presentation separate from those operations.
- Preserve stable preset IDs and compatible versioned requests, responses and events. Keep effect definitions and parameter limits available independently of UI labels. Test changes to shared behaviour across callers.
- Keep client permissions explicit and revocable. Preserve the read-only overlay and the existing restriction on external preset editing. Return only the data each operation needs, excluding credentials, filesystem paths and raw audio.
- Ship 1.0 without an MCP runtime, configuration UI or new client privileges.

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
- Native input with synthetic samples and simulated device events. Cover signed, unsigned and floating-point formats, stereo, clipping, permission denial, device loss, mute, switching and stale callbacks. Verify OBS mode never opens the microphone.
- Mock OBS v5. Cover authentication failure, opt-in meter subscription, input discovery, reconnect, lost events and unrelated audio. Keep a redacted sample payload as a fixture.
- HTTP integration. Cover transparent page delivery, valid and unknown assets, media byte ranges, path traversal rejection, invalid Host, no credentials in public state, initial snapshot and reconnect.
- React and browser tests. Cover preview isolation, preset restoration, asset errors, animation edge triggering and overlay rendering without Tauri globals. Use Vitest and a browser smoke test against built assets.

## Release definition

Run the Windows checks for both the installer and the extracted portable ZIP. Test upgrading each, moving the portable folder, and switching editions without sharing or overwriting data. Verify the downloads contain no debugging configuration or personal files. Report macOS and Linux CI results separately from hands-on verification.

Install → launch → select audio input → choose two assets → copy URL → add browser source → speak. Verify direct capture with OBS closed in another streaming app and verify OBS WebSocket separately. Restart Local Tuber and the streaming software. The same URL and settings must still work. Only direct capture needs microphone access from Local Tuber. Neither mode requires a terminal, webcam, hosted service or Streamer.bot. Report the package locations, tests run, known limitations and remaining platform checks.

## Reference docs

- [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and [distribution](https://v2.tauri.app/distribute/)
- [Vite production builds and multiple HTML entries](https://vite.dev/guide/build.html)
- [OBS remote control setup](https://obsproject.com/kb/remote-control-guide) and [OBS WebSocket v5 protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md#inputvolumemeters)
- [Husky setup](https://typicode.github.io/husky/get-started.html), [lint-staged](https://github.com/lint-staged/lint-staged), [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) and [Oxfmt](https://oxc.rs/docs/guide/usage/formatter.html)
