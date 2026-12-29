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
    width: u32,
    height: u32,
    maximized: bool,
}

impl Placement {
    fn fits_title(&self, origin: (i32, i32), size: (u32, u32)) -> bool {
        let dx = i64::from(self.x) - i64::from(origin.0);
        let dy = i64::from(self.y) - i64::from(origin.1);
        dx >= -16 && dx + 120 <= i64::from(size.0) && dy >= -8 && dy + 40 <= i64::from(size.1)
    }
    fn fit(mut self, origin: (i32, i32), size: (u32, u32), frame: (u32, u32)) -> Self {
        let center = !self.fits_title(origin, size);
        self.width = self.width.min(size.0.saturating_sub(frame.0)).max(1);
        self.height = self.height.min(size.1.saturating_sub(frame.1)).max(1);
        let right = size.0.saturating_sub(self.width + frame.0);
        let bottom = size.1.saturating_sub(self.height + frame.1);
        if center {
            self.x = origin.0.saturating_add_unsigned(right / 2);
            self.y = origin.1.saturating_add_unsigned(bottom / 2);
        } else {
            self.x = self.x.min(origin.0.saturating_add_unsigned(right));
            self.y = self.y.min(origin.1.saturating_add_unsigned(bottom));
        }
        self
    }
}

#[derive(Default, Serialize, Deserialize)]
pub struct Windows {
    main: Option<Placement>,
    settings: Option<Placement>,
}
impl Windows {
    fn slot(&mut self, label: &str) -> &mut Option<Placement> {
        if label == "main" {
            &mut self.main
        } else {
            &mut self.settings
        }
    }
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
    let Some(window) = app.get_webview_window(label).map(|w| w.as_ref().window()) else {
        return;
    };
    let state = app.state::<Mutex<Windows>>();
    let saved = *state.lock().unwrap().slot(label);
    if let Some(p) = saved.filter(|p| p.width > 0 && p.height > 0) {
        let monitors = window.available_monitors().unwrap_or_default();
        let target = monitors
            .into_iter()
            .find(|m| {
                let area = m.work_area();
                p.fits_title(area.position.into(), area.size.into())
            })
            .or_else(|| window.primary_monitor().ok().flatten());
        if let (Some(m), Ok(outer), Ok(inner)) = (target, window.outer_size(), window.inner_size())
        {
            let frame = (
                outer.width.saturating_sub(inner.width),
                outer.height.saturating_sub(inner.height),
            );
            let area = m.work_area();
            let rect = p.fit(area.position.into(), area.size.into(), frame);
            let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
            let _ = window.set_size(PhysicalSize::new(rect.width, rect.height));
            if p.maximized {
                let _ = window.maximize();
            }
        }
    }
    remember(&window);
}

// Windows sends the move event before the framework updates its maximised
// flag. Query the native state so the move cannot overwrite the restore bounds.
#[cfg(windows)]
fn maximized(window: &Window) -> Option<bool> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{IsIconic, IsZoomed};
    let hwnd = window.hwnd().ok()?.0;
    // SAFETY: the handle belongs to the window processing this event.
    unsafe { (IsIconic(hwnd) == 0).then(|| IsZoomed(hwnd) != 0) }
}

#[cfg(not(windows))]
fn maximized(window: &Window) -> Option<bool> {
    if window.is_minimized().ok()? {
        return None;
    }
    window.is_maximized().ok()
}

// Keep the last normal bounds in memory, even when quitting from a maximised
// or minimised window. Persist once at exit instead of on every resize.
pub fn remember(window: &Window) {
    let Some(state) = window.try_state::<Mutex<Windows>>() else {
        return;
    };
    let Some(maximized) = maximized(window) else {
        return;
    };
    if maximized {
        if let Some(p) = state.lock().unwrap().slot(window.label()) {
            p.maximized = true;
        }
    } else if let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) {
        if size.width > 0 && size.height > 0 {
            *state.lock().unwrap().slot(window.label()) = Some(Placement {
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                maximized: false,
            });
        }
    }
}
pub fn save(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let root = app.path().app_data_dir()?;
    let mut tmp = tempfile::NamedTempFile::new_in(&root)?;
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
    fn reposition_after_monitor_removal() {
        let saved = Placement {
            x: -1740,
            y: 100,
            width: 1100,
            height: 780,
            maximized: true,
        };
        assert_eq!(saved.fit((-1920, 0), (1920, 1080), (16, 40)), saved);
        let restored = saved.fit((0, 0), (1024, 768), (16, 40));
        assert_eq!(
            (restored.x, restored.y, restored.width, restored.height),
            (0, 0, 1008, 728)
        );
        assert!(restored.maximized);
        assert_eq!(saved.fit((0, 0), (1920, 1080), (16, 40)).x, 402);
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
