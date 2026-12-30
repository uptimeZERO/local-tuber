use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Window};
use uuid::Uuid;

#[derive(Default)]
pub struct Recovery {
    files: Vec<String>,
    first_run: AtomicBool,
}

// Check before recovery moves damaged files and the library creates presets.json.
// Existing profiles, including those in need of recovery, skip the tour.
fn fresh_profile(root: &Path) -> bool {
    [
        "presets.json",
        "audio.json",
        "integrations.json",
        "windows.json",
    ]
    .iter()
    .all(|file| matches!(root.join(file).try_exists(), Ok(false)))
}

impl Recovery {
    // Only replace malformed settings after preserving the original. In particular,
    // an I/O error must never look like a new profile.
    pub fn read<T>(
        &mut self,
        path: &Path,
        parse: impl FnOnce(&[u8]) -> Option<T>,
    ) -> io::Result<Option<T>> {
        let data = match fs::read(path) {
            Ok(data) => data,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        if let Some(value) = parse(&data) {
            return Ok(Some(value));
        }
        let file = path.with_extension(format!("{}.invalid", Uuid::new_v4()));
        fs::rename(path, &file)?;
        self.files
            .push(path.file_name().unwrap().to_string_lossy().into_owned());
        Ok(None)
    }
}

#[tauri::command]
pub fn startup_notices(state: tauri::State<Recovery>) -> (Vec<String>, bool) {
    (
        state.files.clone(),
        state.first_run.swap(false, Ordering::Relaxed),
    )
}

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
struct Placement {
    x: i32,
    y: i32,
}

impl Placement {
    fn fits_title(&self, origin: (i32, i32), size: (u32, u32)) -> bool {
        let dx = i64::from(self.x) - i64::from(origin.0);
        let dy = i64::from(self.y) - i64::from(origin.1);
        dx >= -16 && dx + 120 <= i64::from(size.0) && dy >= -8 && dy + 40 <= i64::from(size.1)
    }

    fn fit(self, origin: (i32, i32), size: (u32, u32), outer: (u32, u32)) -> Self {
        let right = size.0.saturating_sub(outer.0);
        let bottom = size.1.saturating_sub(outer.1);
        if self.fits_title(origin, size) {
            Self {
                x: self
                    .x
                    .clamp(origin.0, origin.0.saturating_add_unsigned(right)),
                y: self
                    .y
                    .clamp(origin.1, origin.1.saturating_add_unsigned(bottom)),
            }
        } else {
            Self {
                x: origin.0.saturating_add_unsigned(right / 2),
                y: origin.1.saturating_add_unsigned(bottom / 2),
            }
        }
    }
}

// Older windows.json files also stored user-resized dimensions and maximisation.
// Keep the positions and ignore those fields now that the layouts are fixed.
#[derive(Default, Serialize, Deserialize)]
pub struct Windows {
    main: Option<Placement>,
    settings: Option<Placement>,
    pub(crate) scale: Option<u16>,
}
impl Windows {
    fn slot(&mut self, label: &str) -> &mut Option<Placement> {
        if label == "main" {
            &mut self.main
        } else {
            &mut self.settings
        }
    }
    fn percent(&self) -> u16 {
        self.scale.filter(|p| valid_scale(*p)).unwrap_or(100)
    }
}

pub(crate) fn valid_scale(p: u16) -> bool {
    (70..=150).contains(&p) && p.is_multiple_of(10)
}

fn layout(
    base: (u32, u32),
    dpi: f64,
    requested: u16,
    available: (u32, u32),
) -> (u16, PhysicalSize<u32>) {
    let fit = (available.0 as f64 / base.0 as f64).min(available.1 as f64 / base.1 as f64);
    let percent = requested.min((fit * 100. / dpi).floor() as u16).max(1);
    let ratio = dpi * f64::from(percent) / 100.;
    (
        percent,
        PhysicalSize::new(
            (base.0 as f64 * ratio).round() as u32,
            (base.1 as f64 * ratio).round() as u32,
        ),
    )
}

pub fn init(app: &AppHandle, root: &Path, recovery: &mut Recovery) -> io::Result<()> {
    recovery.first_run = AtomicBool::new(fresh_profile(root));
    let saved: Windows = recovery
        .read(&root.join("windows.json"), |bytes| {
            serde_json::from_slice(bytes).ok()
        })?
        .unwrap_or_default();
    app.manage(Mutex::new(saved));
    restore(app, "main");
    Ok(())
}

pub fn restore(app: &AppHandle, label: &str) {
    let Some(state) = app.try_state::<Mutex<Windows>>() else {
        return;
    };
    let percent = state.lock().unwrap().percent();
    let _ = resize(app, label, percent);
}

fn resize(app: &AppHandle, label: &str, percent: u16) -> tauri::Result<u16> {
    let Some(window) = app.get_webview_window(label) else {
        return Ok(percent);
    };
    let saved = *app.state::<Mutex<Windows>>().lock().unwrap().slot(label);
    let pos = window.outer_position()?;
    let position = saved.unwrap_or(Placement { x: pos.x, y: pos.y });
    let monitor = window
        .available_monitors()?
        .into_iter()
        .find(|m| {
            let area = m.work_area();
            position.fits_title(area.position.into(), area.size.into())
        })
        .or(window.primary_monitor()?);
    let Some(m) = monitor else { return Ok(percent) };
    let area = m.work_area();
    let outer = window.outer_size()?;
    let inner = window.inner_size()?;
    let frame = (
        outer.width.saturating_sub(inner.width),
        outer.height.saturating_sub(inner.height),
    );
    let available = (
        area.size.width.saturating_sub(frame.0),
        area.size.height.saturating_sub(frame.1),
    );
    let base = if label == "main" {
        (1100, 780)
    } else {
        (660, 670)
    };
    let (effective, size) = layout(base, m.scale_factor(), percent, available);
    let point = position.fit(
        area.position.into(),
        area.size.into(),
        (size.width + frame.0, size.height + frame.1),
    );
    if (pos.x, pos.y) != (point.x, point.y) {
        window.set_position(PhysicalPosition::new(point.x, point.y))?;
    }
    if inner != size {
        window.set_size(size)?;
    }
    window.set_zoom(f64::from(effective) / 100.)?;
    Ok(effective)
}

#[tauri::command]
pub async fn ui_scale(app: AppHandle, percent: Option<u16>) -> Result<(u16, u16), String> {
    let state = app.state::<Mutex<Windows>>();
    let previous = state.lock().unwrap().percent();
    let requested = percent.unwrap_or(previous);
    if !valid_scale(requested) {
        return Err("Unsupported UI scale".into());
    }
    let effective = resize(&app, "main", requested).map_err(|e| e.to_string())?;
    if percent.is_some() {
        if let Err(e) = resize(&app, "settings", requested) {
            let _ = resize(&app, "main", previous);
            return Err(e.to_string());
        }
        state.lock().unwrap().scale = Some(requested);
        save(&app).map_err(|e| e.to_string())?;
    }
    Ok((requested, effective))
}

pub fn remember(window: &Window) {
    let Some(state) = window.try_state::<Mutex<Windows>>() else {
        return;
    };
    // Ignore moves during hidden construction so centring cannot replace saved coordinates.
    if matches!(window.is_visible(), Ok(true)) && matches!(window.is_minimized(), Ok(false)) {
        if let Ok(pos) = window.outer_position() {
            *state.lock().unwrap().slot(window.label()) = Some(Placement { x: pos.x, y: pos.y });
        }
    }
}
pub fn save(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let profile = app.state::<crate::profile::Profile>();
    let root = &profile.0;
    let mut tmp = tempfile::NamedTempFile::new_in(root)?;
    serde_json::to_writer(&mut tmp, &*app.state::<Mutex<Windows>>().lock().unwrap())?;
    tmp.persist(root.join("windows.json"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_empty_profiles_start_the_guide() {
        for file in [
            "audio.json",
            "windows.json",
            "presets.json",
            "integrations.json",
        ] {
            let dir = tempfile::tempdir().unwrap();
            assert!(fresh_profile(dir.path()));
            fs::write(dir.path().join(file), b"broken").unwrap();
            assert!(!fresh_profile(dir.path()));
        }
    }
    #[test]
    fn restores_old_positions_and_fits_both_dimensions() {
        let old: Windows = serde_json::from_str(
            r#"{"main":{"x":-1740,"y":100,"width":1400,"height":940,"maximized":true}}"#,
        )
        .unwrap();
        assert_eq!(old.percent(), 100);
        let p = old.main.unwrap();
        assert_eq!(p.fit((-1920, 0), (1920, 1080), (1116, 820)), p);
        assert_eq!(
            p.fit((0, 0), (1920, 1080), (1116, 820)),
            Placement { x: 402, y: 130 }
        );
        assert_eq!(
            layout((1100, 780), 1.25, 120, (1920, 1200)),
            (120, PhysicalSize::new(1650, 1170))
        );
        assert_eq!(
            layout((1100, 780), 1., 150, (1024, 710)),
            (91, PhysicalSize::new(1001, 710))
        );
        assert!(!valid_scale(0) && !valid_scale(125) && valid_scale(150));
    }
    #[test]
    fn malformed_files_are_preserved_but_unreadable_paths_are_not_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("windows.json");
        let mut recovery = Recovery::default();
        let parse = |bytes: &[u8]| serde_json::from_slice::<Windows>(bytes).ok();
        assert!(recovery.read(&path, parse).unwrap().is_none());
        assert!(recovery.files.is_empty());
        fs::write(&path, b"broken").unwrap();
        assert!(recovery.read(&path, parse).unwrap().is_none());
        assert_eq!(recovery.files, ["windows.json"]);
        let backup = fs::read_dir(dir.path())
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        assert_eq!(fs::read(backup).unwrap(), b"broken");
        assert!(recovery.read(dir.path(), parse).is_err());
    }
}
