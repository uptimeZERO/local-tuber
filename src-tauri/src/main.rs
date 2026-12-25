#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod audio;
mod detector;
mod mic;
mod obs;
mod server;
use server::{Feed, Snapshot, HOST};
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};

#[derive(Clone)]
struct AppState {
    feed: Feed,
    status: Arc<Mutex<Result<(), String>>>,
}

impl AppState {
    fn start(&self) {
        let mut status = self.status.lock().unwrap();
        if status.is_ok() {
            return;
        }
        let listener = match std::net::TcpListener::bind(HOST).and_then(|l| {
            l.set_nonblocking(true)?;
            Ok(l)
        }) {
            Ok(l) => l,
            Err(e) => {
                *status = Err(e.to_string());
                return;
            }
        };
        *status = Ok(());
        let state = self.clone();
        tauri::async_runtime::spawn(async move {
            let result = async {
                let tcp = tokio::net::TcpListener::from_std(listener)?;
                axum::serve(tcp, server::router(state.feed.clone())).await
            }
            .await;
            *state.status.lock().unwrap() = Err(result
                .err()
                .map_or("Server stopped".into(), |e| e.to_string()));
        });
    }
}

#[tauri::command]
fn status(state: State<AppState>, retry: bool) -> (String, Option<String>, Snapshot) {
    if retry {
        state.start()
    }
    let error = state.status.lock().unwrap().clone().err();
    (
        format!("http://{HOST}/overlay"),
        error,
        *state.feed.borrow(),
    )
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            let state = AppState {
                feed: tokio::sync::watch::channel(Snapshot::default()).0,
                status: Arc::new(Mutex::new(Err("Starting".into()))),
            };
            state.start();
            audio::launch(app, state.feed.clone())?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            status,
            audio::audio_action,
            audio::audio_state,
            audio::level
        ])
        .run(tauri::generate_context!())
        .expect("Could not start Local Tuber");
}
