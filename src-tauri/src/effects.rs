use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Serialize, Deserialize)]
pub struct Control {
    base: u16,
    enabled: bool,
    influence: u16,
}
impl Control {
    fn valid(self, min: u16, max: u16) -> bool {
        (min..=max).contains(&self.base) && self.influence <= 100
    }
    fn valid_duration(self) -> bool {
        self.base <= 2000 && self.influence <= 2000
    }
    fn driven(self) -> bool {
        self.enabled && self.influence > 0
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Pose {
    brightness: Control,
    opacity: Control,
    scale: Control,
    breath: Control,
    float: Control,
    rotation: Control,
    speed: Control,
    shake: Control,
    glow: Control,
    colour: String,
    tint: String,
    blend: Control,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Transition {
    fade: bool,
    duration: Control,
    bounce: Control,
    squash: Control,
    twist: Control,
    time: Control,
}
impl Transition {
    fn valid(&self) -> bool {
        self.duration.valid_duration()
            && self.time.valid_duration()
            && [self.bounce, self.squash, self.twist]
                .iter()
                .all(|v| v.valid(0, 100))
    }
    fn driven(&self) -> bool {
        (self.fade && self.duration.driven())
            || [self.bounce, self.squash, self.twist, self.time]
                .into_iter()
                .any(Control::driven)
    }
}
#[derive(Clone, Serialize, Deserialize)]
struct Cycle {
    amount: Control,
    speed: Control,
    phase: u8,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Effect {
    Brightness {
        amount: Control,
    },
    Opacity {
        amount: Control,
    },
    Scale {
        amount: Control,
    },
    Breath(Cycle),
    Float(Cycle),
    Rotation(Cycle),
    Shake(Cycle),
    Glow {
        amount: Control,
        colour: String,
        tint: String,
        blend: Control,
    },
}
impl Effect {
    fn valid(&self) -> bool {
        match self {
            Self::Brightness { amount } => amount.valid(0, 200),
            Self::Opacity { amount } => amount.valid(0, 100),
            Self::Scale { amount } => amount.valid(50, 130),
            Self::Breath(c) | Self::Float(c) | Self::Rotation(c) | Self::Shake(c) => {
                c.amount.valid(0, 100) && c.speed.valid(25, 250) && c.phase <= 100
            }
            Self::Glow {
                amount,
                colour,
                tint,
                blend,
            } => {
                amount.valid(0, 100)
                    && blend.valid(0, 100)
                    && [colour, tint].iter().all(|s| {
                        s.len() == 7
                            && s.starts_with('#')
                            && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
                    })
            }
        }
    }
    fn driven(&self) -> bool {
        match self {
            Self::Brightness { amount } | Self::Opacity { amount } | Self::Scale { amount } => {
                amount.driven()
            }
            Self::Breath(c) | Self::Float(c) | Self::Rotation(c) | Self::Shake(c) => {
                c.amount.driven() || c.speed.driven()
            }
            Self::Glow { amount, blend, .. } => amount.driven() || blend.driven(),
        }
    }
}
fn valid_group(rows: &[Effect]) -> bool {
    let mut kinds = std::collections::HashSet::new();
    rows.iter()
        .all(|row| kinds.insert(std::mem::discriminant(row)) && row.valid())
}
// Convert the fixed fields from 0.4.2 and earlier on read. Only the new lists are written.
#[derive(Deserialize)]
#[serde(untagged)]
enum Rows<T> {
    Current(Vec<Effect>),
    Legacy(T),
}

fn read_pose<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Vec<Effect>, D::Error> {
    let pose = match Rows::<Pose>::deserialize(deserializer)? {
        Rows::Current(rows) => return Ok(rows),
        Rows::Legacy(p) => p,
    };
    let mut rows = vec![];
    for (amount, neutral, row) in [
        (
            pose.brightness,
            100,
            Effect::Brightness {
                amount: pose.brightness,
            },
        ),
        (
            pose.opacity,
            100,
            Effect::Opacity {
                amount: pose.opacity,
            },
        ),
        (pose.scale, 100, Effect::Scale { amount: pose.scale }),
    ] {
        if amount.base != neutral || amount.enabled {
            rows.push(row)
        }
    }
    let cycle = |amount| Cycle {
        amount,
        speed: pose.speed,
        phase: 0,
    };
    for (amount, row) in [
        (pose.shake, Effect::Shake(cycle(pose.shake))),
        (pose.breath, Effect::Breath(cycle(pose.breath))),
        (pose.float, Effect::Float(cycle(pose.float))),
        (pose.rotation, Effect::Rotation(cycle(pose.rotation))),
    ] {
        if amount.base != 0 || amount.enabled {
            rows.push(row)
        }
    }
    if pose.glow.base != 0
        || pose.glow.enabled
        || pose.blend.base != 0
        || pose.blend.enabled
        || pose.colour != "#bbaaff"
        || pose.tint != "#78ffd6"
    {
        rows.push(Effect::Glow {
            amount: pose.glow,
            colour: pose.colour,
            tint: pose.tint,
            blend: pose.blend,
        })
    }
    Ok(rows)
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Effects {
    motion: bool,
    quiet: i16,
    loud: i16,
    #[serde(deserialize_with = "read_pose")]
    idle: Vec<Effect>,
    #[serde(deserialize_with = "read_pose")]
    active: Vec<Effect>,
    enter: Transition,
    exit: Transition,
}
impl Default for Effects {
    fn default() -> Self {
        serde_json::from_str(include_str!("../../src/effects.json"))
            .expect("bundled effect defaults")
    }
}
impl Effects {
    pub fn merge(&mut self, incoming: Self) {
        for (base, extra) in [
            (&mut self.idle, incoming.idle),
            (&mut self.active, incoming.active),
        ] {
            for row in extra {
                if let Some(old) = base
                    .iter_mut()
                    .find(|old| std::mem::discriminant(*old) == std::mem::discriminant(&row))
                {
                    *old = row;
                } else {
                    base.push(row);
                }
            }
        }
        // Transitions have no drawers. A blank preset contributes no transition.
        for (base, extra) in [
            (&mut self.enter, incoming.enter),
            (&mut self.exit, incoming.exit),
        ] {
            if extra.fade {
                base.fade = true;
                base.duration = extra.duration;
            }
            for (control, new) in [
                (&mut base.bounce, extra.bounce),
                (&mut base.squash, extra.squash),
                (&mut base.twist, extra.twist),
            ] {
                if new.base > 0 || new.driven() {
                    *control = new;
                    base.time = extra.time;
                }
            }
        }
    }
    pub fn respect_motion(&mut self, base: &Self) {
        self.motion &= base.motion;
    }
    pub fn blank() -> Self {
        let mut blank = Self::default();
        blank.idle.clear();
        blank.enter.fade = false;
        blank.enter.bounce.base = 0;
        blank.exit.fade = false;
        blank
    }
    pub fn valid(&self) -> bool {
        self.quiet >= -120
            && self.loud <= 0
            && self.quiet < self.loud
            && valid_group(&self.idle)
            && valid_group(&self.active)
            && self.enter.valid()
            && self.exit.valid()
    }
    pub fn drive(&self, db: f32) -> u8 {
        if !self.motion
            || !db.is_finite()
            || !(self.idle.iter().any(Effect::driven)
                || self.active.iter().any(Effect::driven)
                || self.enter.driven()
                || self.exit.driven())
        {
            return 0;
        }
        ((db - self.quiet as f32) * 100. / (self.loud - self.quiet) as f32)
            .round()
            .clamp(0., 100.) as u8
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub settings: Effects,
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn merge_drawers_by_kind_and_keep_unrelated_settings() {
        let mut base = Effects::default();
        let amount = Control {
            base: 30,
            enabled: false,
            influence: 0,
        };
        let cycle = Cycle {
            amount,
            speed: Control {
                base: 100,
                ..amount
            },
            phase: 75,
        };
        let glow = |colour: &str| Effect::Glow {
            amount,
            colour: colour.into(),
            tint: "#112233".into(),
            blend: amount,
        };
        base.active = vec![Effect::Breath(cycle.clone()), glow("#ffffff")];
        base.quiet = -80;
        let mut extra = Effects::blank();
        extra.active = vec![glow("#ff0066"), Effect::Shake(cycle)];
        extra.idle = vec![Effect::Brightness { amount }];
        base.merge(extra);
        assert!(base.valid() && base.enter.fade && base.quiet == -80);
        assert!(matches!(base.idle.as_slice(),[Effect::Brightness{amount}] if amount.base==30));
        assert!(
            matches!(base.active.as_slice(),[Effect::Breath(_),Effect::Glow{colour,..},Effect::Shake(_)] if colour=="#ff0066")
        );
    }
    #[test]
    fn blank_is_neutral_and_rejects_duplicate_or_invalid_loops() {
        let mut settings = Effects::blank();
        assert!(settings.valid() && settings.idle.is_empty() && settings.active.is_empty());
        for t in [&settings.enter, &settings.exit] {
            assert!(!t.fade && t.bounce.base == 0 && t.squash.base == 0 && t.twist.base == 0);
        }
        let control = Control {
            base: 100,
            enabled: false,
            influence: 20,
        };
        let cycle = Cycle {
            amount: control,
            speed: control,
            phase: 50,
        };
        settings.idle.push(Effect::Breath(cycle.clone()));
        settings.active.push(Effect::Breath(cycle.clone()));
        assert!(settings.valid());
        settings.idle.push(Effect::Breath(cycle.clone()));
        assert!(!settings.valid());
        settings.idle[1] = Effect::Float(Cycle {
            phase: 101,
            ..cycle
        });
        assert!(!settings.valid());
    }
    #[test]
    fn legacy_speed_transfers_to_each_loop_and_survives_round_trip() {
        let mut legacy = serde_json::json!(Effects::default());
        let control = |base| serde_json::json!({"base":base,"enabled":false,"influence":20});
        legacy["active"] = serde_json::json!({
            "brightness":control(100),"opacity":control(100),"scale":control(100),
            "breath":control(30),"float":control(10),"rotation":control(0),"shake":control(0),
            "speed":{"base":175,"enabled":true,"influence":15},
            "glow":control(0),"colour":"#bbaaff","tint":"#78ffd6","blend":control(0)
        });
        let settings: Effects = serde_json::from_value(legacy).unwrap();
        assert!(settings.valid());
        assert_eq!(settings.drive(-10.), 100);
        let saved = serde_json::json!(settings);
        let rows = saved["active"].as_array().unwrap();
        assert_eq!(rows.len(), 2);
        for row in rows {
            assert_eq!(row["speed"]["base"], 175);
            assert_eq!(row["speed"]["influence"], 15);
            assert_eq!(row["phase"], 0);
        }
        let restored: Effects = serde_json::from_value(saved.clone()).unwrap();
        assert_eq!(serde_json::json!(restored), saved);
    }
    #[test]
    fn only_publish_normalised_levels_for_reactive_effects() {
        let mut settings = Effects::default();
        assert!(settings.valid());
        assert_eq!(settings.drive(-10.), 0);
        settings.active.push(Effect::Shake(Cycle {
            amount: Control {
                base: 20,
                influence: 20,
                enabled: true,
            },
            speed: Control {
                base: 100,
                influence: 20,
                enabled: false,
            },
            phase: 0,
        }));

        for (db, pct) in [
            (-120., 0),
            (-60., 0),
            (-35., 50),
            (-10., 100),
            (0., 100),
            (f32::NAN, 0),
        ] {
            assert_eq!(settings.drive(db), pct);
        }
        settings.loud = settings.quiet;
        assert!(!settings.valid());
    }
    #[test]
    fn duration_uses_milliseconds_and_still_mode_stops_levels() {
        let mut settings = Effects::default();
        settings.exit.duration.enabled = true;
        settings.exit.duration.influence = 1500;
        assert!(settings.valid());
        assert_eq!(settings.drive(-10.), 100);
        settings.motion = false;
        assert_eq!(settings.drive(-10.), 0);
        settings.exit.duration.influence = 2001;
        assert!(!settings.valid());
    }
}
