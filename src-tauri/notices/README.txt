Local Tuber third-party acknowledgements

Thanks to the contributors who maintain the software behind Local Tuber.

React, React DOM and Scheduler render the controls and the browser overlay.
Tauri and its JavaScript API connect the desktop and Rust. CPAL reads audio
levels, tungstenite handles OBS WebSocket, and axum and Tokio serve the
local overlay and automation API. The image and matroska-demuxer crates
check imported media. Keyring connects to the system credential store.

THIRD-PARTY.txt lists resolved Rust packages and production npm packages
for this build, their declared licences, source locations and available
licence and notice texts. Some entries are build tools. The inventory is
not a list of every file inside the installer. Each component retains
its own terms. Local Tuber's MIT licence applies to its original work.

Platform components include Microsoft Edge WebView2 on Windows, WebKit
on macOS and WebKitGTK, ALSA and GStreamer on Linux. Their distribution
terms depend on the system and package. Check the actual Linux AppImage
payload for bundled media components before redistributing it.

Source and release information
https://github.com/uptimeZERO/local-tuber
