#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod audio;
mod control;
mod detector;
mod effects;
mod library;
mod lifecycle;
mod mic;
mod obs;
mod profile;
mod server;
use server::{Feed, Snapshot};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, State, WindowEvent};

#[derive(Clone)]
struct AppState {
    viewers: server::Viewers,
    listener: Arc<Mutex<Option<tauri::async_runtime::JoinHandle<()>>>>,
    library: library::Library,
    feed: Feed,
    status: Arc<Mutex<Result<(), String>>>,
}

impl AppState {
    fn start(&self, requested: Option<u16>) {
        let mut status = self.status.lock().unwrap();
        if status.is_ok() {
            return;
        }
        let port = requested.unwrap_or_else(|| self.library.port());
        if port == 0 {
            *status = Err("Choose a port between 1 and 65535.".into());
            return;
        }
        let listener = match std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port))
            .and_then(|l| {
                l.set_nonblocking(true)?;
                Ok(l)
            }) {
            Ok(l) => l,
            Err(e) => {
                *status = Err(match e.kind() {
                    std::io::ErrorKind::AddrInUse => format!("Port {port} is already in use."),
                    std::io::ErrorKind::PermissionDenied => {
                        format!("Access to port {port} was denied.")
                    }
                    _ => format!("Could not open port {port}. {e}"),
                });
                return;
            }
        };
        if requested.is_some() {
            if let Err(e) = self.library.save_port(port) {
                *status = Err(e.into());
                return;
            }
        }
        *status = Ok(());
        let state = self.clone();
        let task = tauri::async_runtime::spawn(async move {
            let result = async {
                let tcp = tokio::net::TcpListener::from_std(listener)?;
                axum::serve(
                    tcp,
                    server::router(
                        state.feed.clone(),
                        state.library.clone(),
                        state.viewers.clone(),
                    ),
                )
                .await
            }
            .await;
            *state.status.lock().unwrap() = Err(result
                .err()
                .map_or("Server stopped".into(), |e| e.to_string()));
        });
        *self.listener.lock().unwrap() = Some(task);
    }
}

#[tauri::command]
fn status(
    state: State<AppState>,
    retry: bool,
    port: Option<u16>,
) -> (String, Option<String>, Snapshot) {
    if retry {
        state.start(port)
    }
    let error = state.status.lock().unwrap().clone().err();
    (
        format!("http://127.0.0.1:{}/overlay", state.library.port()),
        error,
        state.feed.borrow().clone(),
    )
}

fn foreground(w: &tauri::Window) {
    let _ = w.show();
    if w.is_minimized().unwrap_or(false) {
        let _ = w.unminimize();
    }
    let _ = w.set_focus();
}

fn protect_close(window: &tauri::Window) -> bool {
    let Some(state) = window.try_state::<AppState>() else {
        return false;
    };
    if !state.viewers.connected() {
        return false;
    }
    foreground(window);
    let _ = window.emit_to("main", "confirm-quit", ());
    true
}

// Only the project link is exposed to the desktop. No arbitrary URLs or paths.
#[tauri::command]
async fn open_project() -> Result<(), String> {
    open::that("https://github.com/uptimeZERO/local-tuber").map_err(|e| e.to_string())
}

#[tauri::command]
async fn quit(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Close Local Tuber from the main window.".into());
    }
    window.destroy().map_err(|e| e.to_string())
}

fn main() {
    if std::env::args_os().nth(1).is_some_and(|a| a == "--control") {
        control::cli();
    }
    #[cfg(windows)]
    if let Err(error) = profile::prepare() {
        rfd::MessageDialog::new()
            .set_title("Local Tuber")
            .set_level(rfd::MessageLevel::Error)
            .set_description(format!("Cannot open the portable profile. Extract the complete ZIP to a writable folder and check access to Data.\n\n{error}"))
            .show();
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main").map(|w| w.as_ref().window()) {
                foreground(&w);
            }
        }))
        .setup(|app| {
            let feed = tokio::sync::watch::channel(Snapshot::default()).0;
            let root = profile::root(app)?;
            app.manage(profile::Profile(root.clone()));
            library::backup::init(app, &root)?;
            let mut recovery = lifecycle::Recovery::default();
            lifecycle::init(app.handle(), &root, &mut recovery)?;
            let settings = audio::Settings::load(&root.join("audio.json"), &mut recovery)?;
            let library = library::Library::open(
                root.clone(),
                feed.clone(),
                settings.thresholds(),
                &mut recovery,
            )?;
            library.allow(app)?;
            library.flush(None)?;
            let mut levels = feed.subscribe();
            let window = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while levels.changed().await.is_ok() {
                    let frame = {
                        let snapshot = levels.borrow_and_update();
                        (snapshot.speaking, snapshot.drive)
                    };
                    let _ = window.emit_to("main", "effect-frame", frame);
                }
            });
            library.start_actions(app.handle().clone());
            app.manage(library.clone());
            library::hotkeys::setup(app.handle());
            let state = AppState {
                viewers: Default::default(),
                listener: Default::default(),
                feed,
                library,
                status: Arc::new(Mutex::new(Err("Starting".into()))),
            };
            state.start(None);
            audio::launch(
                app,
                state.feed.clone(),
                state.library.thresholds(),
                settings,
            )?;
            control::setup(app, root, &mut recovery)?;
            app.manage(recovery);
            app.manage(state);
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Moved(_) => lifecycle::remember(window),
            WindowEvent::ScaleFactorChanged { .. } => {
                lifecycle::remember(window);
                lifecycle::restore(window.app_handle(), window.label());
            }
            WindowEvent::CloseRequested { api, .. } => {
                lifecycle::remember(window);
                if window.label() == "main" && protect_close(window) {
                    api.prevent_close()
                }
            }
            WindowEvent::Destroyed if window.label() == "settings" => {
                library::backup::close_settings(window.app_handle())
            }
            WindowEvent::Destroyed if window.label() == "main" => {
                if let Some(settings) = window.get_webview_window("settings") {
                    let _ = settings.destroy();
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            lifecycle::startup_notices,
            lifecycle::ui_scale,
            open_project,
            quit,
            control::integrations,
            control::test_control,
            status,
            library::backup::backup,
            library::pick_media,
            library::library_state,
            library::edit_preset,
            library::hotkeys::save_hotkeys,
            library::hotkeys::open_settings,
            library::hotkeys::hotkey_status,
            library::actions::action_state,
            library::actions::run_action,
            audio::audio_action,
            audio::audio_state
        ])
        .build(tauri::generate_context!())
        .expect("Could not start Local Tuber")
        .run(|app, event| match event {
            tauri::RunEvent::ExitRequested { api, .. }
                if !library::backup::restarting(app)
                    && app
                        .get_webview_window("main")
                        .map(|w| w.as_ref().window())
                        .is_some_and(|w| protect_close(&w)) =>
            {
                api.prevent_exit();
            }
            tauri::RunEvent::Exit => {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Some(task) = state.listener.lock().unwrap().take() {
                        task.abort();
                    }
                    control::shutdown(app);
                    library::hotkeys::shutdown(app);
                    app.state::<audio::Audio>().shutdown();
                    let saved = state.library.flush(None).is_ok() && lifecycle::save(app).is_ok();
                    library::backup::finish(app, saved);
                }
            }
            _ => {}
        });
}
