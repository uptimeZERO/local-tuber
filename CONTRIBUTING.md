# Developing Local Tuber

Use Node 24 with npm, Rust stable with rustfmt and Clippy, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). On Windows use the MSVC toolchain, C++ build tools and WebView2. Run `npm ci` in the repository root. It installs the pinned tools and initialises Husky.

| Command                                  | Purpose                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run tauri:dev`                      | Build the overlay and start the native app with the Vite panel                        |
| `npm run dev`                            | Build the overlay and serve the panel for development. Desktop commands require Tauri |
| `npm run overlay`                        | Rebuild the standalone OBS entry before compiling Rust                                |
| `npm run build`                          | Type-check and build both frontend entries                                            |
| `npm run tauri:build`                    | Build the native executable and Windows NSIS installer                                |
| `npm run lint`, `npm run typecheck`      | Run Oxlint and strict TypeScript checks                                               |
| `npm run format`, `npm run format:check` | Apply or verify Oxfmt formatting                                                      |
| `npm test`                               | Run Vitest                                                                            |
| `node tests/smoke.mjs`                   | Check the running overlay in headless Edge                                            |

After `npm run build`, run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` and `cargo test --locked` inside `src-tauri`. Restart the native app after overlay edits to embed the new bundle. Close installed instances before starting a development build. The single-instance plugin focuses an existing window.

Rust embeds only `overlay-dist` for HTTP delivery. The separate desktop bundle uses Tauri IPC. Both views import the same renderer and two original SVGs. The read-only event stream sends the speaking flag, public artwork references and revision. The desktop resolves imported media through its scoped asset protocol. The browser source uses `/media/{id}` with HEAD and byte-range support. The server binds IPv4 loopback and checks Host and Origin. Other local processes can read the overlay.

## Audio

A dedicated Rust worker owns one active input. CPAL reduces each input buffer to a timestamped peak before passing it through a bounded queue. The OBS v5 client uses the second element of each channel in `inputLevelsMul`, the peak after mixer gain. Both paths drive the same monotonic detector. The desktop reads the current level independently of avatar changes. Settings live in `audio.json` under the platform app data directory. Opt-in password storage uses the OS keychain.

For Linux development, install the ALSA and D-Bus development packages in addition to Tauri's prerequisites. On Debian-based systems these include `libasound2-dev`, `libdbus-1-dev` and `pkg-config`.

## Media and presets

The Rust library stores presets and the global overlay port in `presets.json` beside `audio.json`. Version 2 stores global presets as pairs of character and effect IDs, with one app-wide set of detection thresholds. Version 1 files load with one global preset per character and use the active character’s thresholds. Migration stays in memory until the next save. Writes are debounced for 250 ms, use atomic replacement and flush on exit. Imports are copied to the managed `media` directory, validated and decoded in the desktop preview before a slot changes. The shared renderer keeps the previous pose mounted until the replacement loads.

The browser smoke test expects a fresh profile with the built-in cat. Set `TUBER_OVERLAY_PORT` to test a nondefault port. The test also replays simulated speech against the built overlay to check media continuity, transitions, reconnects and motion cancellation.

## Effects

`src/effects.json` defines the protected Default settings for both Rust and TypeScript. A null effect ID selects Default. Idle and Active each store an ordered list of effects with unique kinds. On load, the Rust deserializer converts older fixed controls into rows and transfers movement speed to each configured loop. A phase is a percentage of a cycle and has no mic input. Both transition states retain the existing fixed controls. Keep Rust validation, the editor ranges and the renderer limits consistent when adding controls.

Rust converts input peaks to an integer from 0 to 100 when a preset uses mic influence. Speaking edges and settings changes increment the revision and publish complete snapshots. Between revisions, the server sends only changed levels in named `drive` events, normally at most once every 30 ms. Each new connection starts with a complete snapshot. The desktop receives the same speaking flag and level via `effect-frame`. Both renderers update CSS properties without rerendering media on each sample. The preview test has its own signal and never writes to the server.

## Integration checks

The default Rust suite uses synthetic samples and a local mock OBS server. Two live checks are opt-in. Run them individually from `src-tauri`.

- `cargo test live_input -- --ignored` opens a single input matching `TUBER_INPUT` for one second. Choose a unique device name and obtain permission before running.
- `cargo test live_obs -- --ignored` expects a dedicated OBS instance with an input named Signal at a 0.125 output peak. Set `TUBER_PORT` and `TUBER_PASSWORD` for the test process only.

For preview isolation and effect drawer checks, launch a dedicated Windows test build with WebView2's local debugging port set to 19238 and capture stopped. Run `node tests/panel-smoke.mjs` from the repository root. The suite creates temporary global, character and effect presets and checks that cancellation preserves them before confirming deletion. Set `TUBER_OVERLAY_PORT` if this test instance uses a different port. Close the test instance afterwards.
