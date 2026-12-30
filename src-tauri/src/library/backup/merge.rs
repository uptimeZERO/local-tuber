use super::*;
use crate::effects::Profile;
use crate::library::{actions::Target, Global, Preset};
use tauri_plugin_global_shortcut::Shortcut;

#[derive(Serialize)]
pub(super) struct Conflict {
    key: String,
    kind: &'static str,
    name: String,
    detail: String,
    alternative: String,
}
pub(super) type Choices = BTreeMap<String, bool>;

trait Item: Clone {
    const KIND: &'static str;
    fn id(&self) -> &str;
    fn name(&self) -> &str;
    fn assign(&mut self, id: String, name: String);
    fn same(&self, other: &Self) -> bool;
    fn target(&self) -> Target;
}
macro_rules! item {
    ($ty:ty,$kind:literal,$target:expr,$same:expr) => {
        impl Item for $ty {
            const KIND: &'static str = $kind;
            fn id(&self) -> &str {
                &self.id
            }
            fn name(&self) -> &str {
                &self.name
            }
            fn assign(&mut self, id: String, name: String) {
                self.id = id;
                self.name = name;
            }
            fn same(&self, other: &Self) -> bool {
                ($same)(self, other)
            }
            fn target(&self) -> Target {
                ($target)(self.id.clone())
            }
        }
    };
}
item!(
    Preset,
    "Character",
    Target::Character,
    |a: &Preset, b: &Preset| a.art == b.art
);
item!(
    Profile,
    "Effect",
    |id| Target::Effect(Some(id)),
    |a: &Profile, b: &Profile| serde_json::to_value(&a.settings).ok()
        == serde_json::to_value(&b.settings).ok()
);
item!(
    Global,
    "Global",
    Target::Global,
    |a: &Global, b: &Global| a.character == b.character && a.effect == b.effect
);

// Reserve names from both libraries so a copy never collides with a later incoming preset.
fn suffix(name: &str, reserved: &HashSet<String>) -> String {
    for i in 1.. {
        let tail = if i == 1 {
            " (imported)".into()
        } else {
            format!(" (imported {i})")
        };
        let base: String = name.chars().take(48 - tail.len()).collect();
        let value = format!("{}{tail}", base.trim_end());
        if !reserved.contains(&value.to_lowercase()) {
            return value;
        }
    }
    unreachable!()
}

struct Merge<'a> {
    original: &'a Book,
    choices: &'a Choices,
    conflicts: Vec<Conflict>,
}
impl Merge<'_> {
    fn items<T: Item>(&mut self, into: &mut Vec<T>, from: Vec<T>) -> BTreeMap<String, String> {
        let mut reserved: HashSet<_> = into
            .iter()
            .chain(&from)
            .map(|i| i.name().trim().to_lowercase())
            .collect();
        let mut ids = BTreeMap::new();
        for (index, mut item) in from.into_iter().enumerate() {
            let old = item.id().to_owned();
            let mut name = item.name().trim().to_owned();
            if let Some(existing) = into
                .iter_mut()
                .find(|p| p.name().trim().to_lowercase() == name.to_lowercase())
            {
                if item.same(existing) {
                    ids.insert(old, existing.id().into());
                    continue;
                }
                let key = format!("{}-{index}", T::KIND);
                let target = existing.target();
                let mut users: Vec<_> = self
                    .original
                    .globals
                    .iter()
                    .filter(|g| match &target {
                        Target::Character(id) => g.character == *id,
                        Target::Effect(id) => g.effect == *id,
                        _ => false,
                    })
                    .map(|g| format!("global “{}”", g.name))
                    .collect();
                users.extend(
                    self.original
                        .hotkeys
                        .bindings
                        .iter()
                        .filter(|b| b.target == target)
                        .map(|b| b.shortcut.clone()),
                );
                let detail = if users.is_empty() {
                    String::new()
                } else {
                    format!("Overwrite also affects {}.", users.join(", "))
                };
                let alternative = suffix(&name, &reserved);
                self.conflicts.push(Conflict {
                    key: key.clone(),
                    kind: T::KIND,
                    name,
                    detail,
                    alternative: alternative.clone(),
                });
                if self.choices.get(&key) == Some(&true) {
                    ids.insert(old, existing.id().into());
                    item.assign(existing.id().into(), existing.name().into());
                    *existing = item;
                    continue;
                }
                name = alternative;
                reserved.insert(name.to_lowercase());
            }
            let id = if name != item.name().trim() || into.iter().any(|p| p.id() == old) {
                Uuid::new_v4().to_string()
            } else {
                old.clone()
            };
            ids.insert(old, id.clone());
            item.assign(id, name);
            into.push(item);
        }
        ids
    }
}

pub(super) fn merge(
    current: &Book,
    mut incoming: Book,
    choices: &Choices,
) -> Result<(Book, Vec<Conflict>)> {
    let mut out = current.clone();
    let mut plan = Merge {
        original: current,
        choices,
        conflicts: vec![],
    };
    let characters = plan.items(&mut out.presets, incoming.presets);
    let effects = plan.items(&mut out.effects, incoming.effects);
    let active = incoming.globals[incoming.active].id.clone();
    for g in &mut incoming.globals {
        g.character = characters[&g.character].clone();
        g.effect = g.effect.as_ref().map(|id| effects[id].clone());
    }
    let globals = plan.items(&mut out.globals, incoming.globals);
    out.active = out
        .globals
        .iter()
        .position(|g| g.id == globals[&active])
        .unwrap();
    out.thresholds = incoming.thresholds;
    out.port = incoming.port;
    out.hotkeys.enabled = false;
    for (i, mut b) in incoming.hotkeys.bindings.into_iter().enumerate() {
        match &mut b.target {
            Target::Character(id) => *id = characters[id].clone(),
            Target::Global(id) => *id = globals[id].clone(),
            Target::Effect(Some(id)) => *id = effects[id].clone(),
            Target::Effect(None) => {}
        }
        let shortcut = b.shortcut.parse::<Shortcut>().ok();
        if let Some(pos) = out
            .hotkeys
            .bindings
            .iter()
            .position(|old| old.shortcut.parse::<Shortcut>().ok() == shortcut)
        {
            let old = &out.hotkeys.bindings[pos];
            if *old == b {
                continue;
            }
            let key = format!("Shortcut-{i}");
            let label = |target: &Target| {
                format!(
                    "{} “{}”",
                    match target {
                        Target::Character(_) => "character",
                        Target::Global(_) => "global",
                        Target::Effect(_) => "effect",
                    },
                    target.name(&out).unwrap_or("?")
                )
            };
            plan.conflicts.push(Conflict {
                key: key.clone(),
                kind: "Shortcut",
                name: b.shortcut.clone(),
                detail: format!(
                    "Current {} · Imported {}",
                    label(&old.target),
                    label(&b.target)
                ),
                alternative: String::new(),
            });
            if choices.get(&key) == Some(&true) {
                out.hotkeys.bindings[pos] = b;
            }
        } else {
            out.hotkeys.bindings.push(b);
        }
    }
    validate_book(&out)?;
    Ok((out, plan.conflicts))
}
