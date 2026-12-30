use super::{
    actions::{Command, Overlap, Target},
    Book, Library, View,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Mode {
    Press,
    Hold,
    Toggle,
    Timed,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Binding {
    pub(super) shortcut: String,
    pub(super) target: Target,
    mode: Mode,
    pub(super) replace: bool,
    pub(super) overlap: Overlap,
    seconds: u32,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Config {
    pub(super) enabled: bool,
    pub(super) bindings: Vec<Binding>,
}

impl Book {
    pub(super) fn prune_hotkeys(&mut self) {
        let mut bindings = std::mem::take(&mut self.hotkeys.bindings);
        bindings.retain(|b| b.target.name(self).is_some());
        self.hotkeys.bindings = bindings;
    }
}

impl Config {
    pub(super) fn validate(&self, book: &Book) -> Result<HashMap<Shortcut, Binding>, String> {
        let mut requested = HashMap::new();
        for binding in &self.bindings {
            let key = binding
                .shortcut
                .parse::<Shortcut>()
                .map_err(|_| "Choose a supported shortcut.")?;
            if !key
                .mods
                .intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
                && !key
                    .key
                    .to_string()
                    .strip_prefix('F')
                    .is_some_and(|n| n.parse::<u8>().is_ok_and(|v| (1..=24).contains(&v)))
            {
                return Err(
                    "Choose Ctrl, Alt or the system modifier, or use a function key.".into(),
                );
            }
            if binding.target.name(book).is_none() {
                return Err("That preset no longer exists.".into());
            }
            if binding.mode == Mode::Timed && !(1..=3600).contains(&binding.seconds) {
                return Err("Use 1 to 3600 seconds.".into());
            }
            if matches!(binding.mode, Mode::Hold | Mode::Toggle)
                && binding.overlap == Overlap::Queue
            {
                return Err("Hold and Toggle must pause or interrupt.".into());
            }
            if requested.insert(key, binding.clone()).is_some() {
                return Err(format!("{} is already assigned.", binding.shortcut));
            }
        }
        if !self.enabled {
            requested.clear()
        }
        Ok(requested)
    }
}

#[derive(Default)]
pub struct Registry {
    registered: HashMap<Shortcut, Binding>,
    down: HashSet<Shortcut>,
    problem: Option<String>,
    available: bool,
}

impl Registry {
    fn edge(&mut self, key: Shortcut, pressed: bool) -> Option<Binding> {
        let binding = self.registered.get(&key)?;
        if pressed {
            if !self.down.insert(key) {
                return None;
            }
        } else if !self.down.remove(&key) || binding.mode != Mode::Hold {
            return None;
        }
        Some(binding.clone())
    }
}

type Keys = Mutex<Registry>;

impl Library {
    fn activate(&self, binding: Binding, pressed: bool) -> super::Result<Option<View>> {
        match binding.mode {
            Mode::Press => return self.select_target(binding.target).map(Some),
            Mode::Timed => self.dispatch(Command::Start {
                target: binding.target,
                seconds: binding.seconds,
                overlap: binding.overlap,
                replace: binding.replace,
            })?,
            Mode::Hold | Mode::Toggle => self.dispatch(Command::Latch {
                binding,
                release: !pressed,
            })?,
        }
        Ok(None)
    }
}

fn trigger(app: &AppHandle, key: Shortcut, pressed: bool) {
    let binding = app.state::<Keys>().lock().unwrap().edge(key, pressed);
    let Some(binding) = binding else { return };
    let lib = app.state::<Library>();
    match lib.activate(binding, pressed) {
        Ok(Some(view)) => {
            lib.save_later(app.clone(), view.generation);
            let _ = app.emit_to("main", "library-changed", &view);
        }
        Err(e) => {
            let _ = app.emit_to("main", "library-error", e);
        }
        _ => {}
    }
}

// Reserve additions before releasing the old set so a conflict leaves working shortcuts intact.
fn register(app: &AppHandle, requested: HashMap<Shortcut, Binding>) -> Result<(), String> {
    let keys = app.state::<Keys>();
    let existing = {
        let state = keys.lock().unwrap();
        if !state.available && !requested.is_empty() {
            return Err("Global hotkeys are unavailable on this desktop.".into());
        }
        state.registered.clone()
    };
    let mut added = Vec::new();
    for (&key, binding) in &requested {
        if existing.contains_key(&key) {
            continue;
        }
        if app.global_shortcut().register(key).is_err() {
            for previous in added {
                let _ = app.global_shortcut().unregister(previous);
            }
            return Err(format!(
                "{} is unavailable. Choose a different shortcut or free it in the other app.",
                binding.shortcut
            ));
        }
        added.push(key);
    }
    for key in existing.keys().filter(|k| !requested.contains_key(k)) {
        if app.global_shortcut().unregister(*key).is_err() {
            for previous in added {
                let _ = app.global_shortcut().unregister(previous);
            }
            for old in existing.keys().filter(|k| !requested.contains_key(k)) {
                if !app.global_shortcut().is_registered(*old) {
                    let _ = app.global_shortcut().register(*old);
                }
            }
            return Err("Could not release a shortcut. Restart Local Tuber and try again.".into());
        }
    }
    let mut state = keys.lock().unwrap();
    state.down.retain(|k| requested.get(k) == existing.get(k));
    state.registered = requested;
    state.problem = None;
    Ok(())
}

fn release_removed(app: &AppHandle, old: &Config, new: &Config) {
    for b in &old.bindings {
        if matches!(b.mode, Mode::Hold | Mode::Toggle)
            && (!new.enabled || !new.bindings.contains(b))
        {
            let _ = app.state::<Library>().dispatch(Command::Latch {
                binding: b.clone(),
                release: true,
            });
        }
    }
}

fn report(app: &AppHandle, message: String) {
    app.state::<Keys>().lock().unwrap().problem = Some(message.clone());
    let _ = app.emit_to("main", "library-error", message);
}

pub fn shutdown(app: &AppHandle) {
    if app.state::<Keys>().lock().unwrap().available {
        let _ = app.global_shortcut().unregister_all();
    }
}

pub fn setup(app: &AppHandle) {
    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, key, event| {
            let key = *key;
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                trigger(&handle, key, event.state == ShortcutState::Pressed)
            });
        })
        .build();
    let available = app.plugin(plugin).is_ok();
    app.manage(Keys::new(Registry {
        available,
        ..Default::default()
    }));
    let view = app.state::<Library>().view();
    if view.book.hotkeys.enabled {
        if let Err(e) = view
            .book
            .hotkeys
            .validate(&view.book)
            .and_then(|keys| register(app, keys))
        {
            report(app, format!("Hotkeys are inactive. {e}"));
        }
    }
}

pub(super) fn sync_deletions(app: &AppHandle, config: &Config) {
    let mut active = app.state::<Keys>().lock().unwrap().registered.clone();
    if active.is_empty() {
        return;
    }
    active.retain(|_, b| config.bindings.contains(b));
    if let Err(e) = register(app, active) {
        report(app, e)
    }
}

#[tauri::command]
pub fn hotkey_status(keys: State<Keys>) -> Option<String> {
    keys.lock().unwrap().problem.clone()
}

#[tauri::command]
pub fn save_hotkeys(
    app: AppHandle,
    library: State<Library>,
    config: Config,
) -> Result<View, String> {
    let previous = library.view().book;
    let requested = config.validate(&previous)?;
    let old_keys = app.state::<Keys>().lock().unwrap().registered.clone();
    register(&app, requested)?;
    {
        let mut state = library.inner.lock().unwrap();
        state.book.hotkeys = config.clone();
        state.generation += 1;
        state.dirty = true;
    }
    let view = library.view();
    if let Err(e) = library.flush(Some(view.generation)) {
        let _ = register(&app, old_keys);
        library.inner.lock().unwrap().book.hotkeys = previous.hotkeys;
        return Err(e.into());
    }
    release_removed(&app, &previous.hotkeys, &config);
    let _ = app.emit_to("main", "library-changed", &view);
    Ok(view)
}

#[tauri::command]
pub async fn open_settings(app: AppHandle, backup: Option<bool>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("settings") {
        if backup == Some(true) {
            let _ = window.emit("open-backup", ());
        }
        let _ = window.unminimize();
        return window.set_focus().map_err(|e| e.to_string());
    }
    let builder = WebviewWindowBuilder::new(
        &app,
        "settings",
        WebviewUrl::App(
            if backup == Some(true) {
                "index.html#settings-backup"
            } else {
                "index.html#settings"
            }
            .into(),
        ),
    )
    .title("Local Tuber · Settings")
    .inner_size(660., 670.)
    .resizable(false)
    .maximizable(false)
    .background_color(tauri::window::Color(16, 18, 25, 255))
    .visible(false)
    .center();
    // Both windows share a WebView2 profile and must use identical browser arguments.
    #[cfg(windows)]
    let builder = match app
        .config()
        .app
        .windows
        .first()
        .and_then(|main| main.additional_browser_args.as_deref())
    {
        Some(args) => builder.additional_browser_args(args),
        None => builder,
    };
    let window = builder.build().map_err(|e| e.to_string())?;
    crate::lifecycle::restore(&app, "settings");
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::{
        tests::{change, open},
        Edit,
    };
    fn binding(mode: Mode) -> Binding {
        Binding {
            shortcut: "Ctrl+Alt+F23".into(),
            target: Target::Effect(None),
            mode,
            replace: false,
            overlap: Overlap::Pause,
            seconds: 10,
        }
    }
    #[test]
    fn validates_bindings_and_deduplicates_edges() {
        let book = Book::new(Default::default());
        let mut cfg = Config {
            enabled: false,
            bindings: vec![binding(Mode::Hold)],
        };
        assert!(cfg.validate(&book).unwrap().is_empty());
        cfg.enabled = true;
        let mut registry = Registry {
            registered: cfg.validate(&book).unwrap(),
            ..Default::default()
        };
        let key = "Alt+Control+F23".parse().unwrap();
        assert!(registry.edge(key, true).is_some());
        assert!(registry.edge(key, true).is_none());
        assert!(registry.edge(key, false).is_some());
        assert!(registry.edge(key, false).is_none());
        let mut second = binding(Mode::Toggle);
        second.shortcut = "Alt+Control+F23".into();
        cfg.bindings.push(second);
        assert!(cfg.validate(&book).is_err());
        cfg.bindings[1].shortcut = "A".into();
        assert!(cfg.validate(&book).is_err());
        cfg.bindings[1].shortcut = "F18".into();
        assert!(cfg.validate(&book).is_ok());
        cfg.bindings[1].overlap = Overlap::Queue;
        assert!(cfg.validate(&book).is_err());
    }
    #[test]
    fn hold_and_interrupt_restore_the_latest_selection_across_callers() {
        let dir = tempfile::tempdir().unwrap();
        let lib = open(dir.path());
        let original = lib.view().book.current().id.clone();
        let second = change(
            &lib,
            Edit::Create {
                name: "Second".into(),
            },
        )
        .unwrap()
        .book
        .current()
        .id
        .clone();
        change(
            &lib,
            Edit::Set {
                slot: crate::library::Slot::Idle,
                url: None,
            },
        )
        .unwrap();
        change(
            &lib,
            Edit::Switch {
                id: original.clone(),
            },
        )
        .unwrap();

        // The desktop and control API share the queue. A shortcut can suspend either.
        let timed = |overlap| Command::Start {
            target: Target::Character(original.clone()),
            seconds: 60,
            overlap,
            replace: false,
        };
        lib.dispatch(timed(Overlap::Queue)).unwrap();
        let waiting = lib.run(timed(Overlap::Queue)).unwrap().unwrap();
        let mut hold = binding(Mode::Hold);
        hold.target = Target::Character(second.clone());
        lib.activate(hold.clone(), true).unwrap();
        assert!(lib.feed.borrow().art.idle.is_none());
        assert_eq!(lib.control_status()["queue"][1]["paused"], true);
        let interrupt = lib.run(timed(Overlap::Interrupt)).unwrap().unwrap();
        lib.activate(hold, false).unwrap();
        assert_eq!(lib.control_status()["queue"][0]["key"], interrupt);
        lib.select_target(Target::Character(second.clone()))
            .unwrap();
        assert!(lib.feed.borrow().art.idle.is_some());
        lib.dispatch(Command::Cancel { key: interrupt }).unwrap();
        assert_eq!(lib.control_status()["queue"][0]["paused"], false);
        assert_eq!(lib.control_status()["queue"][1]["key"], waiting);
        lib.dispatch(Command::Clear).unwrap();
        assert!(lib.feed.borrow().art.idle.is_none());
        assert_eq!(lib.control_status()["selection"]["character"], second);
    }

    #[test]
    fn stable_references_survive_rename_and_are_removed_on_delete() {
        let dir = tempfile::tempdir().unwrap();
        let lib = open(dir.path());
        let original = lib.view().book.current().id.clone();
        let created = change(
            &lib,
            Edit::Create {
                name: "Second".into(),
            },
        )
        .unwrap()
        .book;
        let mut press = binding(Mode::Press);
        press.target = Target::Character(created.current().id.clone());
        lib.inner.lock().unwrap().book.hotkeys = Config {
            enabled: true,
            bindings: vec![press.clone()],
        };
        change(
            &lib,
            Edit::Rename {
                name: "New name".into(),
            },
        )
        .unwrap();
        change(&lib, Edit::Switch { id: original }).unwrap();
        lib.flush(None).unwrap();
        let reopened = open(dir.path());
        let config = reopened.view().book.hotkeys;
        assert!(config.enabled && config.bindings.len() == 1);
        let selected = reopened
            .activate(config.bindings[0].clone(), true)
            .unwrap()
            .unwrap();
        assert_eq!(selected.book.current().name, "New name");
        change(&reopened, Edit::Delete).unwrap();
        assert!(reopened.view().book.hotkeys.bindings.is_empty());
        assert!(reopened.activate(press, true).is_err());
    }
}
