use serde::{Deserialize, Serialize};
use std::time::Duration;

pub const FLOOR: f32 = -120.;
pub const WATCHDOG: Duration = Duration::from_millis(500);

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Thresholds {
    pub start: i16,
    pub stop: i16,
    pub hold: u16,
}
impl Default for Thresholds {
    fn default() -> Self {
        Self {
            start: -35,
            stop: -42,
            hold: 200,
        }
    }
}
impl Thresholds {
    pub fn valid(self) -> bool {
        self.stop >= -120 && self.start <= 0 && self.stop < self.start && self.hold <= 2000
    }
}

pub fn decibels(peak: f32) -> Option<f32> {
    (peak.is_finite() && peak >= 0.).then(|| (20. * peak.max(0.000001).log10()).max(FLOOR))
}

// Times are elapsed since the audio worker started, independent of wall clock changes.
#[derive(Default)]
pub struct Detector {
    pub speaking: bool,
    last: Option<Duration>,
    quiet: Option<Duration>,
}

impl Detector {
    pub fn reset(&mut self) {
        *self = Self::default()
    }
    pub fn sample(&mut self, now: Duration, db: f32, t: Thresholds) {
        if !db.is_finite() {
            return;
        }
        self.tick(now, t);
        self.last = Some(now);
        if db >= f32::from(t.stop) {
            self.quiet = None;
            self.speaking |= db >= f32::from(t.start);
        } else if self.speaking {
            self.quiet.get_or_insert(now);
            self.tick(now, t);
        }
    }
    pub fn tick(&mut self, now: Duration, t: Thresholds) -> bool {
        if self
            .last
            .is_some_and(|at| now.saturating_sub(at) >= WATCHDOG)
        {
            self.reset();
            return true;
        }
        if self
            .quiet
            .is_some_and(|at| now.saturating_sub(at) >= Duration::from_millis(t.hold.into()))
        {
            self.speaking = false;
            self.quiet = None
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Duration as D;
    #[test]
    fn thresholds_and_hold() {
        let mut d = Detector::default();
        let t = Thresholds::default();
        for (ms, db, on) in [
            (0, -120., false),
            (1, -35., true),
            (2, -42., true),
            (3, -43., true),
            (202, -50., true),
            (203, -50., false),
            (210, -36., false),
            (211, -30., true),
            (220, -55., true),
            (419, -42., true),
            (430, -50., true),
            (629, -50., true),
            (630, -50., false),
        ] {
            d.sample(D::from_millis(ms), db, t);
            assert_eq!(d.speaking, on, "{ms}");
        }
    }
    #[test]
    fn stale_and_reset() {
        let mut d = Detector::default();
        let t = Thresholds::default();
        d.sample(D::ZERO, 0., t);
        assert!(!d.tick(D::from_millis(499), t));
        assert!(d.tick(D::from_millis(500), t));
        assert!(!d.speaking);
        d.sample(D::from_secs(1), 0., t);
        d.reset();
        assert!(!d.speaking);
        assert!(!Thresholds { start: -42, ..t }.valid());
        assert_eq!(decibels(0.), Some(FLOOR));
        assert_eq!(decibels(f32::NAN), None);
        assert_eq!(decibels(f32::INFINITY), None);
    }
}
