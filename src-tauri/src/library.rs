use crate::{
    audio::Audio,
    detector::Thresholds,
    effects::{Effects, Profile},
    server::Feed,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Emitter, Manager, State};
use uuid::Uuid;

type Result<T> = std::result::Result<T, &'static str>;
const SAVE_ERROR: &str = "Could not save presets. Check free space and app data permissions.";
const INVALID: &str = "Choose a valid PNG, GIF, WebP or WebM file.";
const MAX_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Clone, PartialEq, Serialize, Deserialize, Debug)]
pub struct Art {
    pub idle: Option<String>,
    pub speaking: Option<String>,
}
impl Default for Art {
    fn default() -> Self {
        Self {
            idle: Some("cat-idle".into()),
            speaking: Some("cat-speaking".into()),
        }
    }
}
impl Art {
    fn sources(&self) -> impl Iterator<Item = &String> {
        self.idle.iter().chain(self.speaking.iter())
    }
}
fn filename(url: &str) -> Option<&str> {
    let file = url.strip_prefix("/media/")?;
    let (id, ext) = file.split_once('.')?;
    (matches!(ext, "png" | "gif" | "webp" | "webm") && Uuid::parse_str(id).ok()?.to_string() == id)
        .then_some(file)
}

#[derive(Clone, Serialize, Deserialize)]
struct Preset {
    id: String,
    name: String,
    art: Art,
}
impl Preset {
    fn new(name: String) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            name,
            art: Art::default(),
        }
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Global {
    id: String,
    name: String,
    character: String,
    effect: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
struct Book {
    version: u8,
    port: u16,
    active: usize,
    globals: Vec<Global>,
    presets: Vec<Preset>,
    effects: Vec<Profile>,
    #[serde(default)]
    hotkeys: hotkeys::Config,
    thresholds: Thresholds,
}
#[derive(Deserialize)]
struct LegacyPreset {
    #[serde(flatten)]
    character: Preset,
    thresholds: Thresholds,
    effect: Option<String>,
}
#[derive(Deserialize)]
struct LegacyBook {
    version: u8,
    #[serde(default = "default_port")]
    port: u16,
    active: usize,
    presets: Vec<LegacyPreset>,
    #[serde(default)]
    effects: Vec<Profile>,
}
fn default_port() -> u16 {
    17831
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Edit {
    CreateGlobal { name: String },
    DuplicateGlobal { name: String },
    RenameGlobal { name: String },
    SwitchGlobal { id: String },
    DeleteGlobal,
    Effects { settings: Box<Effects> },
    ChooseEffect { id: Option<String> },
    CreateEffect { name: String },
    CopyEffect { name: String },
    RenameEffect { name: String },
    DeleteEffect,
    Create { name: String },
    Duplicate { name: String },
    Rename { name: String },
    Switch { id: String },
    Delete,
    Set { slot: Slot, url: Option<String> },
    Thresholds { value: Thresholds },
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Slot {
    Idle,
    Speaking,
}
impl Book {
    fn new(thresholds: Thresholds) -> Self {
        let character = Preset::new("Default".into());
        Self {
            version: 2,
            hotkeys: Default::default(),
            port: default_port(),
            active: 0,
            thresholds,
            globals: vec![Global {
                id: Uuid::new_v4().to_string(),
                name: "Default".into(),
                character: character.id.clone(),
                effect: None,
            }],
            presets: vec![character],
            effects: vec![],
        }
    }
    fn load(data: &[u8]) -> Option<Self> {
        if let Ok(book) = serde_json::from_slice::<Self>(data) {
            return Some(book);
        }
        let old: LegacyBook = serde_json::from_slice(data).ok()?;
        if old.version != 1 {
            return None;
        }
        // Preserve the old pairings and use the last active detection settings app-wide.
        let thresholds = old.presets.get(old.active)?.thresholds;
        let (presets, globals) = old
            .presets
            .into_iter()
            .map(|p| {
                let global = Global {
                    id: Uuid::new_v4().to_string(),
                    name: p.character.name.clone(),
                    character: p.character.id.clone(),
                    effect: p.effect,
                };
                (p.character, global)
            })
            .unzip();
        Some(Self {
            version: 2,
            hotkeys: Default::default(),
            port: old.port,
            active: old.active,
            thresholds,
            globals,
            presets,
            effects: old.effects,
        })
    }
    fn global(&self) -> &Global {
        &self.globals[self.active]
    }
    fn character_index(&self) -> usize {
        self.presets
            .iter()
            .position(|p| p.id == self.global().character)
            .expect("validated character reference")
    }
    fn current(&self) -> &Preset {
        &self.presets[self.character_index()]
    }
    fn profile(&self) -> Option<usize> {
        let id = self.global().effect.as_ref()?;
        self.effects.iter().position(|p| &p.id == id)
    }
    fn settings(&self) -> Effects {
        self.profile()
            .map(|i| self.effects[i].settings.clone())
            .unwrap_or_default()
    }
    fn effect_name(&self, name: &str, except: Option<usize>) -> Result<String> {
        let n = name.trim();
        if n.is_empty() || n.chars().count() > 48 || n.chars().any(char::is_control) {
            return Err("Use 1 to 48 characters.");
        }
        if n.eq_ignore_ascii_case("Default")
            || self
                .effects
                .iter()
                .enumerate()
                .any(|(i, p)| Some(i) != except && p.name.to_lowercase() == n.to_lowercase())
        {
            return Err("That effect preset name is already in use.");
        }
        Ok(n.into())
    }
    fn add_effect(&mut self, name: String, settings: Effects) {
        let id = Uuid::new_v4().to_string();
        self.globals[self.active].effect = Some(id.clone());
        self.effects.push(Profile { id, name, settings })
    }
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        let mut profile_ids = HashSet::new();
        let mut names = HashSet::new();
        let mut global_ids = HashSet::new();
        let mut global_names = HashSet::new();
        self.version == 2
            && self.thresholds.valid()
            && self.effects.iter().all(|p| {
                !p.id.is_empty()
                    && profile_ids.insert(&p.id)
                    && !p.name.trim().is_empty()
                    && !p.name.eq_ignore_ascii_case("Default")
                    && names.insert(p.name.to_lowercase())
                    && p.settings.valid()
            })
            && self.port > 0
            && self.active < self.globals.len()
            && self.presets.iter().all(|p| {
                ids.insert(&p.id)
                    && !p.id.is_empty()
                    && !p.name.trim().is_empty()
                    && p.art.sources().all(|s| {
                        matches!(s.as_str(), "cat-idle" | "cat-speaking") || filename(s).is_some()
                    })
            })
            && self.globals.iter().all(|g| {
                !g.id.is_empty()
                    && global_ids.insert(&g.id)
                    && !g.name.trim().is_empty()
                    && global_names.insert(g.name.to_lowercase())
                    && ids.contains(&g.character)
                    && g.effect.as_ref().is_none_or(|id| profile_ids.contains(id))
            })
    }
    fn registered(&self) -> impl Iterator<Item = &String> {
        self.presets
            .iter()
            .flat_map(|p| p.art.sources())
            .filter(|s| filename(s).is_some())
    }
    fn name(&self, raw: &str, rename: bool, global: bool) -> Result<String> {
        let n = raw.trim();
        if n.is_empty() || n.chars().count() > 48 || n.chars().any(char::is_control) {
            return Err("Use a preset name between 1 and 48 characters.");
        }
        let duplicate = |name: &str, id: &str, selected: &str| {
            (!rename || id != selected) && name.to_lowercase() == n.to_lowercase()
        };
        let taken = if global {
            self.globals
                .iter()
                .any(|g| duplicate(&g.name, &g.id, &self.global().id))
        } else {
            self.presets
                .iter()
                .any(|p| duplicate(&p.name, &p.id, &self.global().character))
        };
        if taken {
            return Err("A preset with that name already exists.");
        }
        Ok(n.into())
    }
    fn apply(&mut self, edit: Edit) -> Result<()> {
        let index = self.character_index();
        match edit {
            Edit::CreateGlobal { ref name } | Edit::DuplicateGlobal { ref name } => {
                let name = self.name(name, false, true)?;
                let (character, effect) = if matches!(edit, Edit::DuplicateGlobal { .. }) {
                    (
                        self.global().character.clone(),
                        self.global().effect.clone(),
                    )
                } else {
                    let character = if let Some(p) = self
                        .presets
                        .iter()
                        .find(|p| p.name.eq_ignore_ascii_case("Default"))
                    {
                        p.id.clone()
                    } else {
                        let p = Preset::new("Default".into());
                        let id = p.id.clone();
                        self.presets.push(p);
                        id
                    };
                    (character, None)
                };
                self.active = self.globals.len();
                self.globals.push(Global {
                    id: Uuid::new_v4().to_string(),
                    name,
                    character,
                    effect,
                });
            }
            Edit::RenameGlobal { name } => {
                self.globals[self.active].name = self.name(&name, true, true)?
            }
            Edit::SwitchGlobal { id } => actions::Target::Global(id).select(self)?,
            Edit::DeleteGlobal => {
                if self.globals.len() == 1 {
                    return Err("Keep at least one global preset.");
                }
                self.globals.remove(self.active);
                self.active = self.active.min(self.globals.len() - 1);
            }
            Edit::Effects { settings } => {
                if !settings.valid() {
                    return Err(
                        "Invalid effect settings. Check the microphone range and effect values.",
                    );
                }
                if let Some(i) = self.profile() {
                    self.effects[i].settings = *settings;
                } else {
                    let mut name = "Custom".to_string();
                    let mut n = 2;
                    while self.effect_name(&name, None).is_err() {
                        name = format!("Custom {n}");
                        n += 1;
                    }
                    self.add_effect(name, *settings)
                }
            }
            Edit::ChooseEffect { id } => actions::Target::Effect(id).select(self)?,
            Edit::CreateEffect { name } => {
                self.add_effect(self.effect_name(&name, None)?, Effects::blank())
            }
            Edit::CopyEffect { name } => {
                self.add_effect(self.effect_name(&name, None)?, self.settings())
            }
            Edit::RenameEffect { name } => {
                let i = self.profile().ok_or("Default is protected.")?;
                self.effects[i].name = self.effect_name(&name, Some(i))?;
            }
            Edit::DeleteEffect => {
                let id = self
                    .effects
                    .remove(self.profile().ok_or("Default is protected.")?)
                    .id;
                for preset in &mut self.globals {
                    if preset.effect.as_ref() == Some(&id) {
                        preset.effect = None
                    }
                }
            }
            Edit::Create { ref name } | Edit::Duplicate { ref name } => {
                let name = self.name(name, false, false)?;
                let mut preset = if matches!(edit, Edit::Duplicate { .. }) {
                    self.current().clone()
                } else {
                    Preset::new(name.clone())
                };
                preset.id = Uuid::new_v4().to_string();
                preset.name = name;
                self.globals[self.active].character = preset.id.clone();
                self.presets.push(preset)
            }
            Edit::Rename { name } => self.presets[index].name = self.name(&name, true, false)?,
            Edit::Switch { id } => actions::Target::Character(id).select(self)?,
            Edit::Delete => {
                if self.presets.len() == 1 {
                    return Err("Keep at least one preset.");
                }
                let removed = self.presets.remove(index);
                let replacement = &self.presets[0].id;
                for g in &mut self.globals {
                    if g.character == removed.id {
                        g.character.clone_from(replacement)
                    }
                }
            }
            Edit::Set { slot, url } => {
                let art = &mut self.presets[index].art;
                match slot {
                    Slot::Idle => art.idle = url,
                    Slot::Speaking => art.speaking = url,
                }
            }
            Edit::Thresholds { value } => {
                if !value.valid() {
                    return Err("Stop must be lower than Start.");
                }
                self.thresholds = value;
            }
        }
        Ok(())
    }
}

pub mod actions;
pub mod hotkeys;
struct Store {
    queue: actions::Queue,
    book: Book,
    pending: HashSet<String>,
    removed: HashSet<String>,
    generation: u64,
    dirty: bool,
}
#[derive(Clone)]
pub struct Library {
    pub events: tokio::sync::broadcast::Sender<serde_json::Value>,
    changed: Arc<tokio::sync::Notify>,
    inner: Arc<Mutex<Store>>,
    root: PathBuf,
    feed: Feed,
}
#[derive(Clone, Serialize)]
pub struct View {
    generation: u64,
    #[serde(flatten)]
    book: Book,
    folder: PathBuf,
}
impl Library {
    pub fn open(root: PathBuf, feed: Feed, legacy: Thresholds) -> Self {
        let path = root.join("presets.json");
        let loaded = fs::read(&path)
            .ok()
            .and_then(|data| Book::load(&data))
            .filter(Book::valid);
        let dirty = loaded.is_none();
        if dirty && path.exists() {
            let _ = fs::rename(
                &path,
                root.join(format!("presets-{}.invalid", Uuid::new_v4())),
            );
        }
        let book = loaded.unwrap_or_else(|| Book::new(legacy));
        feed.send_modify(|s| {
            s.art = book.current().art.clone();
            s.effects = book.settings()
        });
        Self {
            root,
            feed,
            events: tokio::sync::broadcast::channel(128).0,
            changed: Arc::default(),
            inner: Arc::new(Mutex::new(Store {
                queue: actions::Queue::default(),
                book,
                pending: HashSet::new(),
                removed: HashSet::new(),
                generation: 0,
                dirty,
            })),
        }
    }
    pub fn thresholds(&self) -> Thresholds {
        self.inner.lock().unwrap().book.thresholds
    }
    pub fn port(&self) -> u16 {
        self.inner.lock().unwrap().book.port
    }
    pub fn save_port(&self, port: u16) -> Result<()> {
        let previous = self.port();
        let change = |value| {
            let mut state = self.inner.lock().unwrap();
            state.book.port = value;
            state.dirty = true;
            state.generation += 1;
            state.generation
        };
        let generation = change(port);
        if let Err(e) = self.flush(Some(generation)) {
            change(previous);
            return Err(e);
        }
        Ok(())
    }
    pub fn allow(&self, app: &tauri::App) -> tauri::Result<()> {
        let scope = app.asset_protocol_scope();
        for url in self.inner.lock().unwrap().book.registered() {
            if let Some(path) = self.file(url) {
                scope.allow_file(path)?
            }
        }
        Ok(())
    }
    fn file(&self, url: &str) -> Option<PathBuf> {
        let path = self.root.join("media").join(filename(url)?);
        fs::symlink_metadata(&path).ok()?.is_file().then_some(path)
    }
    pub fn media(&self, id: &str) -> Option<PathBuf> {
        let url = format!("/media/{id}");
        if !self
            .inner
            .lock()
            .unwrap()
            .book
            .registered()
            .any(|s| s == &url)
        {
            return None;
        }
        self.file(&url)
    }
    fn view(&self) -> View {
        let state = self.inner.lock().unwrap();
        View {
            generation: state.generation,
            book: state.book.clone(),
            folder: self.root.join("media"),
        }
    }
    fn edit(&self, active: &str, global: &str, edit: Edit) -> Result<(View, u64)> {
        let mut state = self.inner.lock().unwrap();
        if state.book.current().id != active || state.book.global().id != global {
            return Err("Preset changed. Try again.");
        }
        if let Edit::Set { url: Some(url), .. } = &edit {
            if !matches!(url.as_str(), "cat-idle" | "cat-speaking")
                && !state.pending.remove(url)
                && !state.book.registered().any(|s| s == url)
            {
                return Err("Import the file again.");
            }
        }
        let old = state.book.current().art.clone();
        let deleting = matches!(edit, Edit::Delete | Edit::DeleteGlobal | Edit::DeleteEffect);
        state.book.apply(edit)?;
        if deleting {
            state.book.prune_hotkeys();
        }
        for src in old.sources() {
            if filename(src).is_some() && !state.book.registered().any(|s| s == src) {
                state.removed.insert(src.clone());
            }
        }
        state.dirty = true;
        state.generation += 1;
        self.publish_edit(&mut state);
        Ok((
            View {
                generation: state.generation,
                book: state.book.clone(),
                folder: self.root.join("media"),
            },
            state.generation,
        ))
    }
    pub fn flush(&self, generation: Option<u64>) -> Result<()> {
        let mut state = self.inner.lock().unwrap();
        if generation.is_some_and(|g| g != state.generation) {
            return Ok(());
        }
        if state.dirty {
            fs::create_dir_all(&self.root).map_err(|_| SAVE_ERROR)?;
            let mut temp = tempfile::NamedTempFile::new_in(&self.root).map_err(|_| SAVE_ERROR)?;
            serde_json::to_writer(&mut temp, &state.book).map_err(|_| SAVE_ERROR)?;
            temp.as_file().sync_all().map_err(|_| SAVE_ERROR)?;
            temp.persist(self.root.join("presets.json"))
                .map_err(|_| SAVE_ERROR)?;
            state.dirty = false;
        }
        if generation.is_none() {
            let pending = std::mem::take(&mut state.pending);
            state.removed.extend(pending);
        }
        for url in state.removed.drain() {
            if let Some(file) = self.file(&url) {
                let _ = fs::remove_file(file);
            }
        }
        Ok(())
    }
    fn import(&self, path: &Path) -> Result<Candidate> {
        let folder = self.root.join("media");
        fs::create_dir_all(&folder).map_err(|_| SAVE_ERROR)?;
        let mut source = fs::File::open(path)
            .map_err(|_| "Could not open this file.")?
            .take(MAX_BYTES + 1);
        let mut temp = tempfile::NamedTempFile::new_in(&folder).map_err(|_| SAVE_ERROR)?;
        let size = std::io::copy(&mut source, &mut temp).map_err(|_| SAVE_ERROR)?;
        if size > MAX_BYTES {
            return Err("Choose a file smaller than 256 MiB.");
        }
        temp.flush().map_err(|_| SAVE_ERROR)?;
        let (ext, alpha) = validate(temp.path())?;
        let name = format!("{}.{ext}", Uuid::new_v4());
        temp.persist_noclobber(folder.join(&name))
            .map_err(|_| SAVE_ERROR)?;
        let url = format!("/media/{name}");
        self.inner.lock().unwrap().pending.insert(url.clone());
        Ok(Candidate { url, alpha })
    }
}

fn validate(path: &Path) -> Result<(&'static str, Option<bool>)> {
    let reader = image::ImageReader::open(path)
        .map_err(|_| INVALID)?
        .with_guessed_format()
        .map_err(|_| INVALID)?;
    let ext = match reader.format() {
        Some(image::ImageFormat::Png) => "png",
        Some(image::ImageFormat::Gif) => "gif",
        Some(image::ImageFormat::WebP) => "webp",
        _ => {
            let file = fs::File::open(path).map_err(|_| INVALID)?;
            let webm = matroska_demuxer::MatroskaFile::open(std::io::BufReader::new(file))
                .map_err(|_| INVALID)?;
            if webm.ebml_header().doc_type() != "webm" {
                return Err(INVALID);
            }
            let track = webm
                .tracks()
                .iter()
                .find(|t| t.video().is_some())
                .ok_or("This WebM has no video track.")?;
            if !matches!(track.codec_id(), "V_VP8" | "V_VP9") {
                return Err("Choose WebM with VP8 or VP9 video.");
            }
            return Ok(("webm", Some(track.video().unwrap().alpha_mode() == Some(1))));
        }
    };
    reader
        .decode()
        .map_err(|_| "This image is damaged or too large to decode.")?;
    Ok((ext, None))
}

#[derive(Serialize)]
pub struct Candidate {
    url: String,
    alpha: Option<bool>,
}
#[tauri::command]
pub async fn pick_media(
    app: tauri::AppHandle,
    library: State<'_, Library>,
) -> Result<Option<Candidate>> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("Avatar artwork", &["png", "gif", "webp", "webm"])
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    let lib = library.inner().clone();
    let item = tauri::async_runtime::spawn_blocking(move || lib.import(file.path()))
        .await
        .map_err(|_| INVALID)??;
    app.asset_protocol_scope()
        .allow_file(library.file(&item.url).ok_or(INVALID)?)
        .map_err(|_| "Cannot preview this import.")?;
    Ok(Some(item))
}
#[tauri::command]
pub fn library_state(library: State<Library>) -> View {
    library.view()
}
#[tauri::command]
pub fn edit_preset(
    app: tauri::AppHandle,
    library: State<Library>,
    audio: State<Audio>,
    active: String,
    global: String,
    effect: Option<String>,
    edit: Edit,
) -> Result<View> {
    // A global hotkey can switch effects while a confirmation is open.
    if matches!(
        edit,
        Edit::DeleteEffect | Edit::RenameEffect { .. } | Edit::CopyEffect { .. }
    ) && library.inner.lock().unwrap().book.global().effect != effect
    {
        return Err("The effect preset changed. Try again.");
    }
    let sync = matches!(edit, Edit::Thresholds { .. });
    let deleting = matches!(edit, Edit::Delete | Edit::DeleteGlobal | Edit::DeleteEffect);
    let notify = app.get_webview_window("settings").is_some()
        && match edit {
            Edit::Thresholds { .. } | Edit::Set { .. } => false,
            Edit::Effects { .. } => library.inner.lock().unwrap().book.profile().is_none(),
            _ => true,
        };
    let (view, generation) = library.edit(&active, &global, edit)?;
    if deleting {
        hotkeys::sync_deletions(&app, &view.book.hotkeys);
    }
    if notify {
        let _ = app.emit_to("settings", "library-changed", &view);
    }
    if sync {
        audio.set_thresholds(view.book.thresholds);
    }
    library.save_later(app, generation);
    Ok(view)
}
impl Library {
    fn save_later(&self, app: tauri::AppHandle, generation: u64) {
        let lib = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(250)).await;
            if let Err(e) = lib.flush(Some(generation)) {
                let _ = app.emit_to("main", "library-error", e);
            }
        });
    }
}

#[cfg(test)]
mod tests;
