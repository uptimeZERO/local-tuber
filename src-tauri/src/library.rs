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
    #[serde(default)]
    effect: Option<String>,
    id: String,
    name: String,
    art: Art,
    thresholds: Thresholds,
}
#[derive(Clone, Serialize, Deserialize)]
struct Book {
    #[serde(default)]
    effects: Vec<Profile>,
    version: u8,
    #[serde(default = "default_port")]
    port: u16,
    active: usize,
    presets: Vec<Preset>,
}
fn default_port() -> u16 {
    17831
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Edit {
    Effects { settings: Box<Effects> },
    ChooseEffect { id: Option<String> },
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
        Self {
            effects: vec![],
            version: 1,
            port: default_port(),
            active: 0,
            presets: vec![Preset {
                effect: None,
                id: Uuid::new_v4().to_string(),
                name: "Default".into(),
                art: Art::default(),
                thresholds,
            }],
        }
    }
    fn current(&self) -> &Preset {
        &self.presets[self.active]
    }
    fn profile(&self) -> Option<usize> {
        let id = self.current().effect.as_ref()?;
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
        self.presets[self.active].effect = Some(id.clone());
        self.effects.push(Profile { id, name, settings })
    }
    fn valid(&self) -> bool {
        let mut ids = HashSet::new();
        let mut profile_ids = HashSet::new();
        let mut names = HashSet::new();
        self.version == 1
            && self.effects.iter().all(|p| {
                !p.id.is_empty()
                    && profile_ids.insert(&p.id)
                    && !p.name.trim().is_empty()
                    && !p.name.eq_ignore_ascii_case("Default")
                    && names.insert(p.name.to_lowercase())
                    && p.settings.valid()
            })
            && self.port > 0
            && self.active < self.presets.len()
            && self.presets.iter().all(|p| {
                ids.insert(&p.id)
                    && p.effect.as_ref().is_none_or(|id| profile_ids.contains(id))
                    && !p.name.trim().is_empty()
                    && p.thresholds.valid()
                    && p.art.sources().all(|s| {
                        matches!(s.as_str(), "cat-idle" | "cat-speaking") || filename(s).is_some()
                    })
            })
    }
    fn registered(&self) -> impl Iterator<Item = &String> {
        self.presets
            .iter()
            .flat_map(|p| p.art.sources())
            .filter(|s| filename(s).is_some())
    }
    fn name(&self, raw: &str, rename: bool) -> Result<String> {
        let n = raw.trim();
        if n.is_empty() || n.chars().count() > 48 || n.chars().any(char::is_control) {
            return Err("Use a preset name between 1 and 48 characters.");
        }
        if self.presets.iter().enumerate().any(|(i, p)| {
            (!rename || i != self.active) && p.name.to_lowercase() == n.to_lowercase()
        }) {
            return Err("A preset with that name already exists.");
        }
        Ok(n.into())
    }
    fn apply(&mut self, edit: Edit) -> Result<()> {
        match edit {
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
            Edit::ChooseEffect { id } => {
                if id
                    .as_ref()
                    .is_some_and(|id| !self.effects.iter().any(|p| p.id == *id))
                {
                    return Err("Unknown effect preset.");
                }
                self.presets[self.active].effect = id;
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
                for preset in &mut self.presets {
                    if preset.effect.as_ref() == Some(&id) {
                        preset.effect = None
                    }
                }
            }
            Edit::Create { ref name } | Edit::Duplicate { ref name } => {
                let name = self.name(name, false)?;
                let mut preset = if matches!(edit, Edit::Duplicate { .. }) {
                    self.current().clone()
                } else {
                    Self::new(Thresholds::default()).presets.remove(0)
                };
                preset.id = Uuid::new_v4().to_string();
                preset.name = name;
                self.active = self.presets.len();
                self.presets.push(preset)
            }
            Edit::Rename { name } => self.presets[self.active].name = self.name(&name, true)?,
            Edit::Switch { id } => {
                self.active = self
                    .presets
                    .iter()
                    .position(|p| p.id == id)
                    .ok_or("Preset no longer exists.")?
            }
            Edit::Delete => {
                if self.presets.len() == 1 {
                    return Err("Keep at least one preset.");
                }
                self.presets.remove(self.active);
                self.active = self.active.min(self.presets.len() - 1);
            }
            Edit::Set { slot, url } => {
                let art = &mut self.presets[self.active].art;
                match slot {
                    Slot::Idle => art.idle = url,
                    Slot::Speaking => art.speaking = url,
                }
            }
            Edit::Thresholds { value } => {
                if !value.valid() {
                    return Err("Stop must be lower than Start.");
                }
                self.presets[self.active].thresholds = value;
            }
        }
        Ok(())
    }
}

struct Store {
    book: Book,
    pending: HashSet<String>,
    removed: HashSet<String>,
    generation: u64,
    dirty: bool,
}
#[derive(Clone)]
pub struct Library {
    inner: Arc<Mutex<Store>>,
    root: PathBuf,
    feed: Feed,
}
#[derive(Serialize)]
pub struct View {
    #[serde(flatten)]
    book: Book,
    folder: PathBuf,
}
impl Library {
    pub fn open(root: PathBuf, feed: Feed, legacy: Thresholds) -> Self {
        let path = root.join("presets.json");
        let loaded = fs::read(&path)
            .ok()
            .and_then(|data| serde_json::from_slice::<Book>(&data).ok())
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
            inner: Arc::new(Mutex::new(Store {
                book,
                pending: HashSet::new(),
                removed: HashSet::new(),
                generation: 0,
                dirty,
            })),
        }
    }
    pub fn thresholds(&self) -> Thresholds {
        self.inner.lock().unwrap().book.current().thresholds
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
        View {
            book: self.inner.lock().unwrap().book.clone(),
            folder: self.root.join("media"),
        }
    }
    fn edit(&self, active: &str, edit: Edit) -> Result<(View, u64)> {
        let mut state = self.inner.lock().unwrap();
        if state.book.current().id != active {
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
        state.book.apply(edit)?;
        let current = state.book.current().art.clone();
        for src in old.sources() {
            if filename(src).is_some() && !state.book.registered().any(|s| s == src) {
                state.removed.insert(src.clone());
            }
        }
        state.dirty = true;
        state.generation += 1;
        self.feed.send_modify(|s| {
            s.art = current;
            s.effects = state.book.settings();
            s.drive = 0;
            s.revision += 1
        });
        Ok((
            View {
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
    edit: Edit,
) -> Result<View> {
    let sync = matches!(
        edit,
        Edit::Thresholds { .. }
            | Edit::Switch { .. }
            | Edit::Create { .. }
            | Edit::Duplicate { .. }
            | Edit::Delete
    );
    let (view, generation) = library.edit(&active, edit)?;
    if sync {
        audio.set_thresholds(view.book.current().thresholds);
    }
    let lib = library.inner().clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(250)).await;
        if let Err(e) = lib.flush(Some(generation)) {
            let _ = app.emit_to("main", "library-error", e);
        }
    });
    Ok(view)
}

#[cfg(test)]
mod tests;
