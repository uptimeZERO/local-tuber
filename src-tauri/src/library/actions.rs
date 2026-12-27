use super::{Art, Book, Effects, Library, Result, Store};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};
use tauri::{Emitter, State};

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "id", rename_all = "camelCase")]
pub enum Target {
    Character(String),
    Global(String),
    Effect(Option<String>),
}

impl Target {
    pub(super) fn name<'a>(&self, book: &'a Book) -> Option<&'a str> {
        match self {
            Self::Character(id) => book
                .presets
                .iter()
                .find(|p| &p.id == id)
                .map(|p| p.name.as_str()),
            Self::Global(id) => book
                .globals
                .iter()
                .find(|p| &p.id == id)
                .map(|p| p.name.as_str()),
            Self::Effect(Some(id)) => book
                .effects
                .iter()
                .find(|p| &p.id == id)
                .map(|p| p.name.as_str()),
            Self::Effect(None) => Some("Default"),
        }
    }

    pub(super) fn select(self, book: &mut Book) -> Result<()> {
        self.name(book).ok_or("That preset no longer exists.")?;
        match self {
            Self::Character(id) => book.globals[book.active].character = id,
            Self::Effect(id) => book.globals[book.active].effect = id,
            Self::Global(id) => book.active = book.globals.iter().position(|p| p.id == id).unwrap(),
        }
        Ok(())
    }
}

#[derive(Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Overlap {
    #[default]
    Queue,
    Interrupt,
    Pause,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Command {
    Start {
        target: Target,
        seconds: u32,
        #[serde(default)]
        overlap: Overlap,
        #[serde(default)]
        replace: bool,
    },
    Cancel {
        key: u64,
    },
    Clear,
    #[serde(skip)]
    Latch {
        binding: super::hotkeys::Binding,
        release: bool,
    },
}

struct Entry {
    key: u64,
    target: Target,
    replace: bool,
    remaining: Duration,
    latch: Option<String>,
    paused: bool,
}

#[derive(Default)]
pub(super) struct Queue {
    items: VecDeque<Entry>,
    deadline: Option<Instant>,
    serial: u64,
}

#[derive(Serialize)]
struct Item {
    key: u64,
    kind: &'static str,
    name: String,
    paused: bool,
    remaining: u64,
    shortcut: Option<String>,
}

#[derive(Serialize)]
pub struct ActionState {
    items: Vec<Item>,
    art: Option<Art>,
    effects: Option<Effects>,
}

impl Queue {
    fn current(&self) -> Option<u64> {
        self.items.front().map(|a| a.key)
    }

    fn advance(&mut self, now: Instant) {
        self.deadline = self.items.front_mut().and_then(|item| {
            item.paused = false;
            item.latch.is_none().then(|| now + item.remaining)
        });
    }

    fn enqueue(&mut self, mut item: Entry, overlap: Overlap, now: Instant) -> Result<()> {
        if self.items.len() >= 100 && overlap != Overlap::Interrupt {
            return Err("The queue is full. Remove an action first.");
        }
        self.serial += 1;
        item.key = self.serial;
        match overlap {
            Overlap::Queue => self.items.push_back(item),
            Overlap::Interrupt => {
                self.items.pop_front();
                self.items.push_front(item);
            }
            Overlap::Pause => {
                if let Some(current) = self.items.front_mut() {
                    if let Some(end) = self.deadline {
                        current.remaining = end.saturating_duration_since(now);
                    }
                    current.paused = true;
                }
                self.items.push_front(item)
            }
        }
        Ok(())
    }

    fn apply(&mut self, book: &Book, command: Command, now: Instant) -> Result<()> {
        let previous = self.current();
        match command {
            Command::Latch { binding, release } => {
                if let Some(index) = self
                    .items
                    .iter()
                    .position(|entry| entry.latch.as_ref() == Some(&binding.shortcut))
                {
                    self.items.remove(index);
                } else if !release {
                    binding
                        .target
                        .name(book)
                        .ok_or("That preset no longer exists.")?;
                    self.enqueue(
                        Entry {
                            key: 0,
                            target: binding.target,
                            replace: binding.replace,
                            remaining: Duration::ZERO,
                            paused: false,
                            latch: Some(binding.shortcut),
                        },
                        binding.overlap,
                        now,
                    )?;
                }
            }
            Command::Start {
                target,
                seconds,
                overlap,
                replace,
            } => {
                target.name(book).ok_or("That preset no longer exists.")?;
                if !(1..=3600).contains(&seconds) {
                    return Err("Choose a duration between 1 and 3600 seconds.");
                }
                self.enqueue(
                    Entry {
                        key: 0,
                        target,
                        replace,
                        remaining: Duration::from_secs(seconds.into()),
                        paused: false,
                        latch: None,
                    },
                    overlap,
                    now,
                )?;
            }
            Command::Cancel { key } => self.items.retain(|item| item.key != key),
            Command::Clear => self.items.clear(),
        }
        if previous != self.current() {
            self.advance(now)
        }
        Ok(())
    }
}

impl Store {
    fn rendered(&self) -> (Art, Effects) {
        let mut art = self.book.current().art.clone();
        let mut effects = self.book.settings();
        if let Some(item) = self.queue.items.front() {
            let incoming = match &item.target {
                Target::Character(id) => {
                    if let Some(p) = self.book.presets.iter().find(|p| &p.id == id) {
                        art = p.art.clone()
                    }
                    return (art, effects);
                }
                Target::Global(id) => {
                    let global = self.book.globals.iter().find(|g| &g.id == id).unwrap();
                    art = self
                        .book
                        .presets
                        .iter()
                        .find(|p| p.id == global.character)
                        .unwrap()
                        .art
                        .clone();
                    &global.effect
                }
                Target::Effect(id) => id,
            };
            let mut extra = self
                .book
                .effects
                .iter()
                .find(|p| Some(&p.id) == incoming.as_ref())
                .map(|p| p.settings.clone())
                .unwrap_or_default();
            if item.replace || matches!(item.target, Target::Global(_)) {
                extra.respect_motion(&effects);
                effects = extra;
            } else {
                effects.merge(extra);
            }
        }
        (art, effects)
    }

    fn action_state(&self, now: Instant) -> ActionState {
        let items = self
            .queue
            .items
            .iter()
            .enumerate()
            .map(|(i, item)| {
                let remaining = if i == 0 {
                    self.queue
                        .deadline
                        .map_or(Duration::ZERO, |end| end.saturating_duration_since(now))
                } else {
                    item.remaining
                };
                Item {
                    key: item.key,
                    name: item.target.name(&self.book).unwrap().into(),
                    kind: match item.target {
                        Target::Global(_) => "Global",
                        Target::Character(_) => "Character",
                        Target::Effect(_) => "Effect",
                    },
                    paused: item.paused,
                    shortcut: item.latch.clone(),
                    remaining: remaining.as_millis() as u64,
                }
            })
            .collect();
        let (art, effects) = self.queue.items.front().map(|_| self.rendered()).unzip();
        ActionState {
            items,
            art,
            effects,
        }
    }
}

fn selection(book: &Book) -> Value {
    let g = book.global();
    json!({"global":g.id,"character":g.character,"effect":g.effect})
}
impl Library {
    pub(super) fn select_target(&self, target: Target) -> Result<super::View> {
        {
            let mut state = self.inner.lock().unwrap();
            target.select(&mut state.book)?;
            state.generation += 1;
            state.dirty = true;
            self.publish_edit(&mut state);
        }
        Ok(self.view())
    }
    pub fn select(&self, app: &tauri::AppHandle, target: Target) -> Result<()> {
        let view = self.select_target(target)?;
        self.save_later(app.clone(), view.generation);
        let _ = app.emit_to("main", "library-changed", &view);
        Ok(())
    }
    pub fn catalog(&self) -> Value {
        let state = self.inner.lock().unwrap();
        let b = &state.book;
        let mut effects = vec![json!({"id":null,"name":"Default"})];
        effects.extend(b.effects.iter().map(|p| json!({"id":p.id,"name":p.name})));
        let globals: Vec<_> = b
            .globals
            .iter()
            .map(|p| json!({"id":p.id,"name":p.name}))
            .collect();
        let characters: Vec<_> = b
            .presets
            .iter()
            .map(|p| json!({"id":p.id,"name":p.name}))
            .collect();
        json!({"global":globals,"character":characters,"effect":effects})
    }
    pub fn control_status(&self) -> Value {
        let state = self.inner.lock().unwrap();
        let queue:Vec<_>=state.queue.items.iter().map(|item|json!({
            "key":item.key, "target":item.target, "paused":item.paused, "replace":item.replace
        })).collect();
        json!({"selection":selection(&state.book),"queue":queue})
    }

    fn publish(&self, state: &Store) {
        let (art, effects) = state.rendered();
        self.feed.send_modify(|s| {
            s.art = art;
            s.effects = effects;
            s.drive = 0;
            s.revision += 1;
        });
    }

    pub(super) fn publish_edit(&self, state: &mut Store) {
        if !state.queue.items.is_empty() {
            let previous = state.queue.current();
            state
                .queue
                .items
                .retain(|item| item.target.name(&state.book).is_some());
            if previous != state.queue.current() {
                state.queue.advance(Instant::now())
            }
            self.changed.notify_one();
        }
        self.publish(state);
        if self.events.receiver_count() > 0 {
            let _ = self
                .events
                .send(json!({"type":"presets","selection":selection(&state.book)}));
        }
    }

    fn expire(&self, state: &mut Store, now: Instant) -> bool {
        if state.queue.deadline.is_some_and(|end| end <= now) {
            if let Some(item) = state.queue.items.pop_front() {
                let _ = self.events.send(json!({"type":"completed","key":item.key}));
            }
            state.queue.advance(now);
            self.publish(state);
            return true;
        }
        false
    }

    pub fn dispatch(&self, command: Command) -> Result<()> {
        self.run(command).map(drop)
    }
    pub fn run(&self, command: Command) -> Result<Option<u64>> {
        let start = matches!(command, Command::Start { .. });
        let mut guard = self.inner.lock().unwrap();
        let state = &mut *guard;
        let now = Instant::now();
        if self.expire(state, now) {
            self.changed.notify_one();
        }
        let previous = state.queue.current();
        state.queue.apply(&state.book, command, now)?;
        // Waiting actions must not reset a running animation or its mic level.
        if previous != state.queue.current() {
            self.publish(state)
        }
        self.changed.notify_one();
        let key = start.then_some(state.queue.serial);
        let _ = self
            .events
            .send(json!({"type":"queue","current":state.queue.current()}));
        Ok(key)
    }

    pub fn start_actions(&self, app: tauri::AppHandle) {
        let lib = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let (deadline, view) = {
                    let mut state = lib.inner.lock().unwrap();
                    let now = Instant::now();
                    lib.expire(&mut state, now);
                    (state.queue.deadline, state.action_state(now))
                };
                let _ = app.emit_to("main", "actions", &view);
                // Coalesce bursts of desktop snapshots to one per frame. Commands,
                // overlay updates and subscriber events are still dispatched immediately.
                let next_frame = Instant::now() + Duration::from_millis(16);
                if let Some(end) = deadline {
                    tokio::select! {
                        _ = tokio::time::sleep_until(end.into()) => continue,
                        _ = lib.changed.notified() => {},
                    }
                } else {
                    lib.changed.notified().await;
                }
                let wake = deadline.map_or(next_frame, |end| end.min(next_frame));
                if wake > Instant::now() {
                    tokio::time::sleep_until(wake.into()).await;
                }
            }
        });
    }
}

#[tauri::command]
pub fn action_state(library: State<Library>) -> ActionState {
    library.inner.lock().unwrap().action_state(Instant::now())
}

#[tauri::command]
pub fn run_action(library: State<Library>, command: Command) -> Result<()> {
    library.dispatch(command)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::{
        tests::{change, open},
        Edit, Slot,
    };
    fn start(target: Target, overlap: Overlap) -> Command {
        Command::Start {
            target,
            seconds: 10,
            overlap,
            replace: false,
        }
    }
    #[test]
    fn queue_pauses_and_resumes_exact_remaining_time() {
        let book = Book::new(Default::default());
        let mut q = Queue::default();
        let at = Instant::now();
        let seconds = Duration::from_secs;
        let trigger = |overlap| start(Target::Effect(None), overlap);
        q.apply(&book, trigger(Overlap::Queue), at).unwrap();
        q.apply(&book, trigger(Overlap::Queue), at + seconds(1))
            .unwrap();
        assert_eq!(q.deadline, Some(at + seconds(10)));
        q.apply(&book, trigger(Overlap::Pause), at + seconds(3))
            .unwrap();
        assert!(q.items[1].paused);
        assert_eq!(q.items[1].remaining, seconds(7));
        q.apply(&book, trigger(Overlap::Interrupt), at + seconds(4))
            .unwrap();
        assert_eq!(q.current(), Some(4));
        q.apply(&book, Command::Cancel { key: 4 }, at + seconds(5))
            .unwrap();
        assert_eq!(q.current(), Some(1));
        assert_eq!(q.deadline, Some(at + seconds(12)));
        q.apply(&book, Command::Cancel { key: 2 }, at + seconds(6))
            .unwrap();
        assert_eq!(q.deadline, Some(at + seconds(12)));
        q.apply(&book, Command::Clear, at + seconds(7)).unwrap();
        assert!(q.deadline.is_none() && q.items.is_empty());
    }

    #[test]
    fn overrides_follow_edits_and_never_write_to_disk() {
        let dir = tempfile::tempdir().unwrap();
        let lib = open(dir.path());
        let base = lib.view().book.global().id.clone();
        let other = change(&lib, Edit::CreateGlobal { name: "Sad".into() })
            .unwrap()
            .book;
        let temporary = other.global().id.clone();
        change(&lib, Edit::Create { name: "Sad".into() }).unwrap();
        change(
            &lib,
            Edit::Set {
                slot: Slot::Idle,
                url: None,
            },
        )
        .unwrap();
        change(&lib, Edit::SwitchGlobal { id: base }).unwrap();
        lib.flush(None).unwrap();
        let saved = std::fs::read(dir.path().join("presets.json")).unwrap();
        lib.dispatch(start(Target::Global(temporary), Overlap::Queue))
            .unwrap();
        assert!(lib.feed.borrow().art.idle.is_none());
        lib.flush(None).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("presets.json")).unwrap(),
            saved
        );
        assert_eq!(open(dir.path()).feed.borrow().art, Art::default());
        change(
            &lib,
            Edit::Set {
                slot: Slot::Speaking,
                url: None,
            },
        )
        .unwrap();
        assert!(lib.feed.borrow().art.speaking.is_some());
        let mut state = lib.inner.lock().unwrap();
        let due = state.queue.deadline.unwrap();
        lib.expire(&mut state, due);
        assert!(lib.feed.borrow().art.speaking.is_none());
        assert!(lib.feed.borrow().art.idle.is_some());
    }

    #[test]
    fn deleted_targets_and_invalid_commands_cannot_block_queue() {
        let dir = tempfile::tempdir().unwrap();
        let lib = open(dir.path());
        let book = change(
            &lib,
            Edit::Create {
                name: "Custom".into(),
            },
        )
        .unwrap()
        .book;
        let id = book.current().id.clone();
        lib.dispatch(start(Target::Character(id.clone()), Overlap::Queue))
            .unwrap();
        lib.dispatch(start(Target::Character(id.clone()), Overlap::Queue))
            .unwrap();
        lib.dispatch(start(Target::Effect(None), Overlap::Queue))
            .unwrap();
        change(&lib, Edit::Delete).unwrap();
        assert!(lib
            .dispatch(start(Target::Character(id), Overlap::Interrupt))
            .is_err());
        for seconds in [0, 3601] {
            assert!(lib
                .dispatch(Command::Start {
                    target: Target::Effect(None),
                    seconds,
                    overlap: Overlap::Interrupt,
                    replace: true
                })
                .is_err());
        }
        let state = lib.inner.lock().unwrap();
        assert_eq!(state.queue.current(), Some(3));
        assert_eq!(state.queue.items.len(), 1);
    }
}

#[cfg(test)]
mod hotkey_tests {
    use super::*;
    #[test]
    fn latch_pauses_without_a_deadline_and_interrupt_discards_only_current() {
        let book = Book::new(Default::default());
        let mut q = Queue::default();
        let at = Instant::now();
        let t = |n| at + Duration::from_secs(n);
        let timed = || Command::Start {
            target: Target::Effect(None),
            seconds: 20,
            overlap: Overlap::Queue,
            replace: false,
        };
        let latch = |key: &str, release, overlap| {
            let binding = serde_json::from_value(serde_json::json!({
              "shortcut":key,"target":{"kind":"effect","id":null},"seconds":10,
              "mode":"hold","replace":false,"overlap":overlap
            }))
            .unwrap();
            Command::Latch { binding, release }
        };
        q.apply(&book, timed(), t(0)).unwrap();
        q.apply(&book, timed(), t(1)).unwrap();
        q.apply(&book, latch("F1", false, Overlap::Pause), t(3))
            .unwrap();
        assert!(q.deadline.is_none());
        assert!(q.items[1].paused);
        q.apply(&book, latch("F2", false, Overlap::Pause), t(4))
            .unwrap();
        q.apply(&book, latch("F1", true, Overlap::Pause), t(9))
            .unwrap();
        assert!(q.deadline.is_none());
        q.apply(&book, latch("F2", false, Overlap::Pause), t(10))
            .unwrap();
        assert_eq!(q.deadline, Some(t(27)));
        q.apply(&book, latch("F1", false, Overlap::Interrupt), t(12))
            .unwrap();
        q.apply(&book, latch("F1", true, Overlap::Interrupt), t(15))
            .unwrap();
        assert_eq!(q.current(), Some(2));
        assert_eq!(q.deadline, Some(t(35)));
        q.apply(&book, Command::Clear, t(16)).unwrap();
        q.apply(&book, latch("F1", true, Overlap::Pause), t(17))
            .unwrap();
        assert!(q.items.is_empty());
    }
}
