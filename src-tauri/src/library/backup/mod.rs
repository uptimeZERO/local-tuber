mod archive;
mod merge;
#[cfg(test)]
mod tests;
mod transaction;
use super::{Book, Library};
use anyhow::{ensure, Context, Result};
use merge::{merge, Choices};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::Path,
    sync::Mutex,
};
use tauri::{AppHandle, Manager, WebviewWindow};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
struct Manifest {
    format: u8,
    book: Book,
    audio: crate::audio::Settings,
    scale: u16,
    clients: Vec<crate::control::Permission>,
}

fn validate_book(book: &Book) -> Result<()> {
    ensure!(
        book.effects
            .iter()
            .all(|e| !e.name.trim().eq_ignore_ascii_case("Default")),
        "Default effects cannot be replaced."
    );
    ensure!(book.valid(), "Invalid presets or references.");
    for group in [
        book.presets.iter().map(|p| &p.name).collect::<Vec<_>>(),
        book.effects.iter().map(|p| &p.name).collect(),
        book.globals.iter().map(|p| &p.name).collect(),
    ] {
        let mut names = HashSet::new();
        for name in group {
            ensure!(
                name.trim().chars().count() <= 48
                    && !name.chars().any(char::is_control)
                    && names.insert(name.trim().to_lowercase()),
                "Invalid or duplicate preset name."
            );
        }
    }
    book.hotkeys.validate(book).map_err(anyhow::Error::msg)?;
    Ok(())
}
impl Manifest {
    fn check(&mut self) -> Result<()> {
        ensure!(
            self.format == 1 && crate::lifecycle::valid_scale(self.scale),
            "Unsupported backup format or UI scale."
        );
        validate_book(&self.book)?;
        self.book.hotkeys.enabled = false;
        self.audio = self.audio.clone().for_restore()?;
        crate::control::Config::restored(&self.clients)?;
        Ok(())
    }
}
struct Session {
    id: String,
    current: Book,
    incoming: Manifest,
    media: tempfile::TempDir,
    pending: Option<Book>,
}
impl Session {
    fn review(&self, choices: &Choices) -> Result<(Value, Book)> {
        let (book, conflicts) = merge(&self.current, self.incoming.book.clone(), choices)?;
        let b = &self.incoming.book;
        Ok((
            json!({
                "id": self.id,
                "characters": b.presets.len(),
                "globals": b.globals.len(),
                "effects": b.effects.len(),
                "hotkeys": b.hotkeys.bindings.len(),
                "port": b.port,
                "scale": self.incoming.scale,
                "audio": self.incoming.audio,
                "thresholds": b.thresholds,
                "clients": self.incoming.clients,
                "active": book.globals[book.active].name,
                "conflicts": conflicts
            }),
            book,
        ))
    }
}
type State = Mutex<Option<Session>>;
fn warn(message: String) {
    rfd::MessageDialog::new()
        .set_title("Local Tuber · Backup & Restore")
        .set_description(message)
        .set_level(rfd::MessageLevel::Warning)
        .show();
}
pub fn init(app: &tauri::App, root: &Path) -> Result<()> {
    fs::create_dir_all(root)?;
    if let Err(e) = transaction::recover(root) {
        warn(format!("Cannot finish reverting an interrupted restore. Check free space and permissions before restarting. {e}"));
        return Err(e);
    }
    if let Err(e) = transaction::upgrade(root, env!("CARGO_PKG_VERSION")) {
        warn(format!("Could not create the upgrade backup. Please check your profile and export a manual backup. {e:#}"));
    }
    app.manage(State::default());
    Ok(())
}
pub fn close_settings(app: &AppHandle) {
    if let Some(state) = app.try_state::<State>() {
        let mut slot = state.lock().unwrap();
        if slot.as_ref().is_some_and(|s| s.pending.is_none()) {
            slot.take();
        }
    }
}
pub fn restarting(app: &AppHandle) -> bool {
    app.try_state::<State>().is_some_and(|s| {
        s.lock()
            .unwrap()
            .as_ref()
            .is_some_and(|s| s.pending.is_some())
    })
}
pub fn finish(app: &AppHandle, saved: bool) {
    let Some(session) = app.state::<State>().lock().unwrap().take() else {
        return;
    };
    let Some(book) = &session.pending else { return };
    let lib = app.state::<Library>();
    if !saved || !same(&lib, &session) {
        warn("The profile changed or could not be saved. Restore cancelled. Review it again in Settings.".into());
    } else if let Err(e) = transaction::commit(&lib.root, &session, book) {
        warn(format!(
            "Restore failed. Local Tuber will check for unfinished changes at startup. {e:#}"
        ));
    }
}
fn same(lib: &Library, session: &Session) -> bool {
    serde_json::to_vec(&lib.inner.lock().unwrap().book).ok()
        == serde_json::to_vec(&session.current).ok()
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Operation {
    Export,
    File,
    Folder,
    Cancel { id: String },
    Review { id: String, choices: Choices },
    Apply { id: String, choices: Choices },
}

fn run(app: &AppHandle, operation: Operation) -> Result<Value> {
    let lib = app.state::<Library>();
    let root = &lib.root;
    let state = app.state::<State>();
    let dialog = rfd::FileDialog::new().add_filter("Local Tuber backup", &["ltbackup"]);
    match operation {
        Operation::Export => {
            let Some(mut path) = dialog.set_file_name("Local Tuber.ltbackup").save_file() else {
                return Ok(Value::Null);
            };
            if path.extension().is_none() {
                path.set_extension("ltbackup");
                ensure!(!path.try_exists()?, "Choose a new backup name.");
            }
            ensure!(
                path.extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("ltbackup")),
                "Choose a .ltbackup file."
            );
            let generation = lib.inner.lock().unwrap().generation;
            lib.flush(Some(generation)).map_err(anyhow::Error::msg)?;
            archive::export(root, &path)?;
            Ok(json!(path))
        }
        Operation::File | Operation::Folder => {
            let folder = matches!(operation, Operation::Folder);
            let Some(path) = (if folder {
                rfd::FileDialog::new()
                    .set_title("Choose the Local Tuber data folder")
                    .pick_folder()
            } else {
                let backups = root.join("Backups");
                if backups.is_dir() {
                    dialog.set_directory(backups).pick_file()
                } else {
                    dialog.pick_file()
                }
            }) else {
                return Ok(Value::Null);
            };
            if folder {
                ensure!(
                    path.canonicalize()? != root.canonicalize()?,
                    "Choose a different installation’s data folder."
                )
            }
            let current = lib.inner.lock().unwrap().book.clone();
            let (incoming, media) = archive::stage(root, &current, &path, folder)?;
            let session = Session {
                id: Uuid::new_v4().to_string(),
                current,
                incoming,
                media,
                pending: None,
            };
            let (summary, _) = session.review(&Choices::new())?;
            let mut slot = state.lock().unwrap();
            ensure!(
                slot.as_ref().is_none_or(|s| s.pending.is_none()),
                "Restore in progress."
            );
            *slot = Some(session);
            Ok(summary)
        }
        Operation::Cancel { id } => {
            let mut slot = state.lock().unwrap();
            if slot
                .as_ref()
                .is_some_and(|s| s.id == id && s.pending.is_none())
            {
                slot.take();
            }
            Ok(Value::Null)
        }
        Operation::Review {
            ref id,
            ref choices,
        }
        | Operation::Apply {
            ref id,
            ref choices,
        } => {
            let mut slot = state.lock().unwrap();
            let session = slot
                .as_mut()
                .filter(|s| s.id == *id && s.pending.is_none())
                .context("Choose the backup again.")?;
            ensure!(
                same(&lib, session),
                "Presets changed during review. Cancel and reopen the backup."
            );
            let (summary, book) = session.review(choices)?;
            if matches!(operation, Operation::Apply { .. }) {
                ensure!(
                    summary["conflicts"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .all(|c| choices.contains_key(c["key"].as_str().unwrap())),
                    "Resolve all conflicts first."
                );
                session.pending = Some(book);
                drop(slot);
                app.request_restart();
            }
            Ok(summary)
        }
    }
}

#[tauri::command]
pub async fn backup(
    window: WebviewWindow,
    operation: Operation,
) -> std::result::Result<Value, String> {
    if window.label() != "settings" {
        return Err("Open Settings to manage backups.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        run(window.app_handle(), operation).map_err(|e| format!("{e:#}"))
    })
    .await
    .map_err(|e| e.to_string())?
}
