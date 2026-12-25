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

Rust embeds only `overlay-dist` for HTTP delivery. The separate desktop bundle uses Tauri IPC. Both views import the same renderer and two original SVGs. The read-only event stream sends just the speaking flag and revision for these fixed assets. The server binds IPv4 loopback and checks Host and Origin. Other local processes can read the overlay.
