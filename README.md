# Local Tuber

Milestone 1 is a Windows x64 preview of the packaged PNGTuber overlay. The **Manual test** switch changes the cat in the desktop preview and every connected Browser Source. It starts idle. Microphone detection and custom artwork are planned for later milestones.

## Try it in OBS

1. Install the unsigned Windows build from `src-tauri/target/release/bundle/nsis/Local Tuber_0.1.0_x64-setup.exe` and launch **Local Tuber** from the desktop.
2. Wait for **Server online** and click **Copy OBS URL**.
3. In OBS add a **Browser** source, leave **Local file** unchecked and paste `http://127.0.0.1:17831/overlay`. Set width and height to 800. Place the source above your background.
4. Toggle **Speaking**. Keep the app running while streaming. Minimising is fine. Closing the window stops the server.

If OBS opened before the app and shows a blank page, refresh the Browser Source after the server comes online. A loaded page automatically reconnects. If port 17831 is occupied, free the port and click **Retry server**. The port is fixed for this milestone.

## Development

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

Rust embeds only `overlay-dist` for HTTP delivery. The separate desktop bundle uses Tauri IPC. Both views import the same renderer and two original SVGs. The read-only event stream sends just the speaking flag and revision for these fixed assets. The server binds IPv4 loopback and checks Host and Origin. Other local processes can read the overlay.

## Verification

The Windows desktop shortcut was tested with Vite stopped. A separate portable OBS instance displayed the 800 × 800 Browser Source over a solid colour, switched states and continued displaying the avatar with the panel minimised. No gameplay session was recorded or streamed. macOS and Linux packaging, signing and live audio checks remain outside this milestone.
