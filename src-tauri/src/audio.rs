use crate::{
    detector::{decibels, Detector, Thresholds, FLOOR, WATCHDOG},
    mic, obs,
    server::Feed,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{mpsc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager, State};

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Input {
    pub id: String,
    pub name: String,
}
#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Direct,
    Obs,
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Settings {
    version: u8,
    mode: Mode,
    mic: String,
    obs: Option<Input>,
    port: u16,
    remember: bool,
    enabled: bool,
    mute: bool,
    #[serde(default)]
    thresholds: Thresholds,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            version: 1,
            mode: Mode::Direct,
            mic: String::new(),
            obs: None,
            port: 4455,
            remember: false,
            enabled: false,
            mute: false,
            thresholds: Thresholds::default(),
        }
    }
}
impl Settings {
    pub(crate) fn for_restore(mut self) -> anyhow::Result<Self> {
        anyhow::ensure!(
            self.version == 1 && self.port > 0 && self.thresholds.valid(),
            "Invalid audio settings."
        );
        self.enabled = false;
        self.remember = false;
        self.thresholds = Thresholds::default();
        Ok(self)
    }
    pub fn load(path: &Path, recovery: &mut crate::lifecycle::Recovery) -> std::io::Result<Self> {
        Ok(recovery
            .read(path, |bytes| {
                serde_json::from_slice::<Self>(bytes)
                    .ok()
                    .filter(|s| s.version == 1 && s.port > 0 && s.thresholds.valid())
            })?
            .unwrap_or_default())
    }
    pub fn thresholds(&self) -> Thresholds {
        self.thresholds
    }
    fn save(&self, path: &Path) -> std::io::Result<()> {
        let parent = path.parent().unwrap();
        fs::create_dir_all(parent)?;
        let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
        let mut global = serde_json::to_value(self)?;
        global.as_object_mut().unwrap().remove("thresholds");
        tmp.write_all(&serde_json::to_vec(&global)?)?;
        tmp.as_file().sync_all()?;
        tmp.persist(path)?;
        Ok(())
    }
}
#[derive(Clone, Serialize, Default, PartialEq)]
pub struct Panel {
    settings: Settings,
    inputs: Vec<Input>,
    status: String,
    active: bool,
    muted: bool,
    speaking: bool,
    warning: String,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Mode {
        mode: Mode,
    },
    Refresh,
    Select {
        input: Input,
    },
    Start {
        port: u16,
        password: Option<String>,
        remember: bool,
    },
    Stop,
    Mute,
    #[serde(skip)]
    SetMute(bool),
    #[serde(skip)]
    Shutdown(mpsc::Sender<()>),
    #[serde(skip)]
    Thresholds {
        value: Thresholds,
    },
}
pub struct Audio {
    tx: mpsc::Sender<Action>,
    panel: Mutex<Panel>,
}
impl Audio {
    pub fn shutdown(&self) {
        // Drop the stream without changing the user's auto-resume preference.
        let (ack, done) = mpsc::channel();
        if self.tx.send(Action::Shutdown(ack)).is_ok() {
            let _ = done.recv_timeout(Duration::from_millis(500));
        }
    }
    pub fn status(&self) -> serde_json::Value {
        let p = self.panel.lock().unwrap();
        serde_json::json!({"active":p.active,"muted":p.muted,"speaking":p.speaking})
    }
    pub fn set_mute(&self, value: bool) -> Result<(), &'static str> {
        let p = self.panel.lock().unwrap();
        if p.settings.mode != Mode::Direct || !p.active {
            return Err("Start microphone capture in Local Tuber first.");
        }
        self.tx
            .send(Action::SetMute(value))
            .map_err(|_| "Audio unavailable.")
    }

    pub fn set_thresholds(&self, value: Thresholds) {
        let _ = self.tx.send(Action::Thresholds { value });
    }
}
#[tauri::command]
pub fn audio_action(state: State<Audio>, action: Action) -> Result<(), String> {
    state
        .tx
        .send(action)
        .map_err(|_| "Audio service stopped. Restart Local Tuber.".into())
}
#[tauri::command]
pub fn audio_state(state: State<Audio>) -> Panel {
    state.panel.lock().unwrap().clone()
}
enum Source {
    Direct(mic::Mic),
    Obs(Box<obs::Obs>),
}
struct Worker {
    panel: Panel,
    path: PathBuf,
    source: Option<Source>,
    detector: Detector,
    db: f32,
    feed: Feed,
    origin: Instant,
    password: String,
    retry: Option<Instant>,
    backoff: u64,
}
fn credential(port: u16) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(crate::profile::credential_service(), &format!("obs-{port}"))
}
impl Worker {
    fn reset(&mut self) {
        self.db = FLOOR;
        self.detector.reset();
        self.publish()
    }
    fn publish(&mut self) {
        let on = self.detector.speaking;
        self.panel.speaking = on;
        self.feed.send_if_modified(|s| {
            if s.speaking == on {
                if self.db == FLOOR && s.drive != 0 {
                    s.drive = 0;
                    return true;
                }
                return false;
            }
            s.speaking = on;
            s.drive = s.effects.drive(self.db);
            s.revision += 1;
            true
        });
    }
    fn close(&mut self) {
        self.reset();
        self.source = None;
        self.retry = None;
        self.panel.active = false;
        self.panel.muted = false;
        self.panel.status = "Stopped".into();
    }
    fn refresh(&mut self) {
        if self.panel.settings.mode == Mode::Direct {
            match mic::list() {
                Ok(list) => {
                    self.panel.inputs = list;
                    if self.panel.inputs.is_empty() {
                        self.panel.status =
                            "No microphones found. Connect a device and refresh.".into()
                    }
                }
                Err(e) => self.panel.status = e.into(),
            }
        }
    }
    fn save(&mut self) {
        if self.panel.settings.save(&self.path).is_err() {
            self.panel.warning = "Settings could not be saved. Check the app data folder.".into()
        }
    }
    fn lost(&mut self, reason: obs::Failure) {
        self.close();
        if reason == obs::Failure::Auth {
            self.panel.status = "OBS authentication failed. Check the password and retry.".into();
            self.panel.settings.enabled = false;
            self.save()
        } else {
            self.panel.status = format!("OBS unavailable. Retrying in {} s…", self.backoff);
            self.retry = Some(Instant::now() + Duration::from_secs(self.backoff));
            self.backoff = (self.backoff * 2).min(30);
        }
    }
    fn start(&mut self) {
        self.start_with(mic::Mic::open)
    }
    fn start_with(&mut self, open: impl FnOnce(&str) -> Result<mic::Mic, &'static str>) {
        self.close();
        let s = &self.panel.settings;
        match s.mode {
            Mode::Direct => match open(&s.mic) {
                Ok(m) => {
                    self.source = Some(Source::Direct(m));
                    self.panel.active = true;
                    self.panel.muted = s.mute;
                    self.panel.status = if s.mute { "Muted locally" } else { "Listening" }.into()
                }
                Err(e) => self.panel.status = e.into(),
            },
            Mode::Obs => {
                match obs::Obs::connect(s.port, &self.password, s.obs.clone()) {
                    Ok(obs) => {
                        if s.remember
                            && credential(s.port)
                                .and_then(|k| k.set_password(&self.password))
                                .is_err()
                        {
                            self.panel.settings.remember = false;
                            self.panel.warning="Secure storage unavailable. Using the password for this session only.".into();
                            self.save();
                        }
                        self.source = Some(Source::Obs(Box::new(obs)));
                        self.panel.active = true;
                        self.panel.status = "Reading OBS inputs…".into()
                    }
                    Err(reason) => self.lost(reason),
                }
            }
        }
    }
    fn action(&mut self, action: Action) {
        match action {
            Action::Shutdown(_) => unreachable!(),
            Action::Mode { mode } => {
                self.close();
                self.panel.inputs.clear();
                self.panel.settings.enabled = false;
                self.panel.settings.mode = mode;
                if mode == Mode::Obs && self.panel.settings.remember {
                    self.load_password();
                }
                self.refresh()
            }
            Action::Refresh => {
                self.refresh();
                return;
            }
            Action::Select { input } => {
                if !self.panel.inputs.contains(&input) {
                    return;
                }
                let resume = self.panel.settings.mode == Mode::Obs && self.panel.active;
                self.close();
                match self.panel.settings.mode {
                    Mode::Direct => self.panel.settings.mic = input.id,
                    Mode::Obs => self.panel.settings.obs = Some(input),
                }
                self.panel.settings.enabled = resume;
                if resume {
                    self.start()
                }
            }
            Action::Start {
                port,
                password,
                remember,
            } => {
                if port == 0 {
                    return;
                }
                self.close();
                self.panel.warning.clear();
                self.backoff = 1;
                if self.panel.settings.mode == Mode::Obs {
                    let s = &mut self.panel.settings;
                    if port != s.port {
                        self.password.clear()
                    }
                    if s.remember
                        && (!remember || port != s.port)
                        && credential(s.port)
                            .and_then(|k| k.delete_credential())
                            .is_err()
                    {
                        self.panel.warning =
                            "Could not remove the old OBS password. Check your system keychain."
                                .into()
                    }
                    s.port = port;
                    if let Some(p) = password {
                        self.password = p
                    }
                    s.remember = remember;
                }
                self.panel.settings.enabled = true;
                self.start()
            }
            Action::Stop => {
                self.close();
                self.panel.settings.enabled = false
            }
            Action::SetMute(value) => {
                if self.panel.active && self.panel.settings.mute != value {
                    self.action(Action::Mute)
                }
                return;
            }
            Action::Mute => {
                if self.panel.settings.mode != Mode::Direct {
                    return;
                }
                self.panel.settings.mute = !self.panel.settings.mute;
                self.panel.muted = self.panel.settings.mute;
                if let Some(Source::Direct(mic)) = &mut self.source {
                    mic.discard();
                }
                self.reset();
                if self.panel.active {
                    self.panel.status = if self.panel.muted {
                        "Muted locally"
                    } else {
                        "Listening"
                    }
                    .into()
                }
            }
            Action::Thresholds { value } => {
                if !value.valid() {
                    return;
                }
                self.panel.settings.thresholds = value;
                return;
            }
        }
        self.save()
    }
    fn load_password(&mut self) {
        match credential(self.panel.settings.port).and_then(|k| k.get_password()) {
            Ok(p) => self.password = p,
            Err(_) => {
                self.panel.settings.enabled = false;
                self.panel.warning =
                    "Enter the OBS password again. Secure storage unavailable.".into();
            }
        }
    }
    fn step(&mut self) {
        if self.retry.is_some_and(|at| at <= Instant::now()) {
            self.start()
        }
        let sample;
        match &mut self.source {
            Some(Source::Direct(m)) => match m.poll() {
                Ok(s) => sample = s,
                Err(msg) => {
                    self.close();
                    self.panel.status = msg.into();
                    return;
                }
            },
            Some(Source::Obs(o)) => {
                match o.poll() {
                    Ok(peak) => sample = peak.map(|p| (Instant::now(), p)),
                    Err(e) => {
                        self.lost(e);
                        return;
                    }
                }
                if o.ready {
                    self.backoff = 1
                }
                if self.panel.inputs != o.inputs {
                    self.panel.inputs.clone_from(&o.inputs)
                }
                self.panel.muted = o.muted != Some(false);
                self.panel.status = match (o.ready, &o.selected, o.muted) {
                    (false, _, _) => "Reading OBS inputs…",
                    (_, None, _) => "Connected · Choose an input",
                    (_, _, Some(true)) => "Muted in OBS",
                    (_, _, Some(false)) => "Connected · Listening",
                    _ => "Input unavailable · Check the OBS source",
                }
                .into();
                if self.panel.settings.obs != o.selected {
                    self.panel.settings.obs.clone_from(&o.selected);
                    self.save()
                }
            }
            None => return,
        }
        let t = self.panel.settings.thresholds;
        if self.panel.muted {
            self.reset();
            return;
        }
        if let Some((at, peak)) = sample {
            if at.elapsed() < WATCHDOG {
                if let Some(db) = decibels(peak) {
                    self.db = db;
                    self.detector
                        .sample(at.saturating_duration_since(self.origin), db, t);
                }
            }
        }
        if self.detector.tick(self.origin.elapsed(), t) {
            self.db = FLOOR
        }
        self.publish()
    }
}

pub fn launch(
    app: &tauri::App,
    feed: Feed,
    thresholds: Thresholds,
    mut settings: Settings,
) -> tauri::Result<()> {
    let path = app.state::<crate::profile::Profile>().0.join("audio.json");
    settings.thresholds = thresholds;
    let panel = Panel {
        settings,
        status: "Stopped".into(),
        ..Panel::default()
    };
    let (tx, rx) = mpsc::channel();
    app.manage(Audio {
        tx,
        panel: Mutex::new(panel.clone()),
    });
    let handle = app.handle().clone();
    std::thread::spawn(move || {
        let mut w = Worker {
            panel,
            path,
            source: None,
            detector: Detector::default(),
            db: FLOOR,
            feed,
            origin: Instant::now(),
            password: String::new(),
            retry: None,
            backoff: 1,
        };
        w.refresh();
        if w.panel.settings.remember && w.panel.settings.mode == Mode::Obs {
            w.load_password()
        }
        if w.panel.settings.enabled {
            w.start()
        }
        let state = handle.state::<Audio>();
        let events = &handle.state::<crate::library::Library>().events;
        let mut meter_at = Instant::now();
        let mut drive_at = Instant::now();
        let mut drive_peak = FLOOR;
        let mut peak = FLOOR;
        loop {
            let mut panel = state.panel.lock().unwrap();
            let onset = w.panel.speaking && !panel.speaking;
            if *panel != w.panel {
                if events.receiver_count() > 0 {
                    for (kind, previous, value) in [
                        ("speech", panel.speaking, w.panel.speaking),
                        ("mute", panel.muted, w.panel.muted),
                        ("connection", panel.active, w.panel.active),
                    ] {
                        if previous != value {
                            let _ = events.send(serde_json::json!({"type":kind,"value":value}));
                        }
                    }
                }
                panel.clone_from(&w.panel);
                let _ = handle.emit_to("main", "audio", &w.panel);
            }
            drop(panel);
            // Preserve brief peaks between frames. Speaking edges go out immediately.
            if w.panel.active && !w.panel.muted {
                peak = peak.max(w.db);
                drive_peak = if onset || w.db == FLOOR {
                    w.db
                } else {
                    drive_peak.max(w.db)
                };
                if onset || meter_at.elapsed() >= Duration::from_millis(16) {
                    let _ = handle.emit_to("main", "meter", peak);
                    meter_at = Instant::now();
                    peak = FLOOR;
                }
                // A separate cadence avoids delaying speech edges or dropping short peaks.
                if onset || drive_at.elapsed() >= Duration::from_millis(30) {
                    w.feed.send_if_modified(|s| {
                        let drive = s.effects.drive(drive_peak);
                        if s.drive == drive {
                            return false;
                        }
                        s.drive = drive;
                        true
                    });
                    drive_at = Instant::now();
                    drive_peak = FLOOR;
                }
            } else {
                peak = FLOOR;
                drive_peak = FLOOR;
            }
            let delay = match w.source {
                // Both sources block on input with a short timeout in step().
                Some(_) => 0,
                None => 80,
            };
            match rx.recv_timeout(Duration::from_millis(delay)) {
                Ok(Action::Shutdown(ack)) => {
                    w.close();
                    let _ = ack.send(());
                    break;
                }
                Ok(action) => w.action(action),
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            w.step();
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests;
