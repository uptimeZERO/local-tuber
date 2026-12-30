use std::path::PathBuf;
use tauri::Manager;

pub struct Profile(pub PathBuf);

#[cfg(windows)]
static PORTABLE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

#[cfg(windows)]
fn portable_root(folder: &std::path::Path) -> std::io::Result<Option<PathBuf>> {
    let marker = folder.join("LocalTuber.portable");
    if !marker.try_exists()? {
        return Ok(None);
    }
    if !marker.is_file() {
        return Err(std::io::Error::other("Invalid LocalTuber.portable marker"));
    }
    let root = folder.join("Data");
    std::fs::create_dir_all(&root)?;
    // Test actual write access, including ACLs, before loading any settings.
    tempfile::NamedTempFile::new_in(&root)?.close()?;
    Ok(Some(root))
}

#[cfg(windows)]
pub fn prepare() -> std::io::Result<()> {
    let exe = std::env::current_exe()?;
    if let Some(root) = portable_root(exe.parent().unwrap())? {
        // Both windows must use the same isolated cache. Set before starting Tauri.
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", root.join("WebView2"));
        PORTABLE.set(root).unwrap();
    }
    Ok(())
}

pub fn root(app: &tauri::App) -> tauri::Result<PathBuf> {
    #[cfg(windows)]
    if let Some(root) = PORTABLE.get() {
        return Ok(root.clone());
    }
    app.path().app_data_dir()
}

pub fn credential_service() -> &'static str {
    #[cfg(windows)]
    if PORTABLE.get().is_some() {
        return "app.localtuber.desktop.portable";
    }
    "app.localtuber.desktop"
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn only_marker_enables_portable_storage() {
        let folder = tempfile::tempdir().unwrap();
        let data = folder.path().join("Data");
        fs::create_dir(&data).unwrap();
        fs::write(data.join("presets.json"), "existing").unwrap();
        assert_eq!(portable_root(folder.path()).unwrap(), None);
        fs::write(folder.path().join("LocalTuber.portable"), "").unwrap();
        assert_eq!(portable_root(folder.path()).unwrap().unwrap(), data);
        assert_eq!(
            fs::read_to_string(data.join("presets.json")).unwrap(),
            "existing"
        );
    }

    #[test]
    fn inaccessible_portable_data_never_falls_back_to_installed() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("LocalTuber.portable"), "").unwrap();
        fs::write(folder.path().join("Data"), "blocked").unwrap();
        assert!(portable_root(folder.path()).is_err());
    }
}
