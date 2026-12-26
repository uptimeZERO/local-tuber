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
impl Pose {
    fn strengths(&self) -> [Control; 7] {
        [
            self.opacity,
            self.breath,
            self.float,
            self.rotation,
            self.shake,
            self.glow,
            self.blend,
        ]
    }
    fn valid(&self) -> bool {
        self.strengths().iter().all(|v| v.valid(0, 100))
            && self.brightness.valid(0, 200)
            && self.scale.valid(50, 130)
            && self.speed.valid(25, 250)
            && [&self.colour, &self.tint].iter().all(|s| {
                s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
            })
    }
    fn driven(&self) -> bool {
        self.strengths().into_iter().any(Control::driven)
            || self.brightness.driven()
            || self.scale.driven()
            || self.speed.driven()
    }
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
pub struct Effects {
    motion: bool,
    quiet: i16,
    loud: i16,
    idle: Pose,
    active: Pose,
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
    pub fn valid(&self) -> bool {
        self.quiet >= -120
            && self.loud <= 0
            && self.quiet < self.loud
            && self.idle.valid()
            && self.active.valid()
            && self.enter.valid()
            && self.exit.valid()
    }
    pub fn drive(&self, db: f32) -> u8 {
        if !self.motion
            || !db.is_finite()
            || !(self.idle.driven()
                || self.active.driven()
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
    fn only_publish_normalised_levels_for_reactive_effects() {
        let mut settings = Effects::default();
        assert!(settings.valid());
        assert_eq!(settings.drive(-10.), 0);
        settings.active.shake.enabled = true;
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
