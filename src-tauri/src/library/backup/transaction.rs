use super::*;
use std::io::Write;

const SETTINGS: [&str; 4] = [
    "audio.json",
    "integrations.json",
    "windows.json",
    "presets.json",
];
const JOURNAL: &str = ".restore-rollback";

fn atomic(path: &Path, data: &[u8]) -> Result<()> {
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    temp.write_all(data)?;
    temp.as_file().sync_all()?;
    temp.persist(path)?;
    Ok(())
}

fn discard(root: &Path) -> Result<()> {
    let trash = tempfile::tempdir_in(root)?;
    fs::rename(root.join(JOURNAL), trash.path().join("done"))?;
    Ok(())
}

// A journal is visible only between preparing all originals and committing all replacements.
pub(super) fn recover(root: &Path) -> Result<()> {
    let journal = root.join(JOURNAL);
    if !journal.try_exists()? {
        return Ok(());
    }
    ensure!(
        fs::symlink_metadata(&journal)?.is_dir(),
        "Invalid restore journal."
    );
    for name in SETTINGS {
        let old = journal.join(name);
        let dest = root.join(name);
        if old.try_exists()? {
            atomic(&dest, &fs::read(old)?)?;
        } else if journal.join(format!("{name}.absent")).is_file() && dest.try_exists()? {
            fs::remove_file(dest)?;
        }
    }
    discard(root)
}

pub(super) fn commit(root: &Path, session: &Session, book: &Book) -> Result<()> {
    install(root, session, book, atomic)
}
fn install(
    root: &Path,
    session: &Session,
    book: &Book,
    write: impl Fn(&Path, &[u8]) -> Result<()>,
) -> Result<()> {
    let mut windows: crate::lifecycle::Windows = archive::read(root, "windows.json")?;
    windows.scale = Some(session.incoming.scale);
    let clients = crate::control::Config::restored(&session.incoming.clients)?;
    let updates = [
        serde_json::to_vec(&session.incoming.audio)?,
        serde_json::to_vec(&clients)?,
        serde_json::to_vec(&windows)?,
        serde_json::to_vec(book)?,
    ];
    let original = tempfile::tempdir_in(root)?;
    for name in SETTINGS {
        let file = root.join(name);
        if file.try_exists()? {
            ensure!(
                fs::symlink_metadata(&file)?.is_file(),
                "Cannot replace {name}."
            );
            fs::copy(file, original.path().join(name))?;
        } else {
            fs::write(original.path().join(format!("{name}.absent")), [])?;
        }
    }
    fs::rename(original.path(), root.join(JOURNAL))?;
    let mut added = vec![];
    let result = (|| -> Result<()> {
        for entry in fs::read_dir(session.media.path())? {
            let entry = entry?;
            let folder = root.join("media");
            fs::create_dir_all(&folder)?;
            ensure!(
                fs::symlink_metadata(&folder)?.is_dir(),
                "Invalid artwork folder."
            );
            let to = folder.join(entry.file_name());
            ensure!(!to.try_exists()?, "Artwork changed during restore.");
            fs::rename(entry.path(), &to)?;
            added.push(to);
        }
        for (name, data) in SETTINGS.into_iter().zip(updates) {
            write(&root.join(name), &data)?;
        }
        discard(root)
    })();
    if result.is_err() {
        recover(root)?;
        for path in added {
            let _ = fs::remove_file(path);
        }
    }
    result
}

pub(super) fn upgrade(root: &Path, version: &str) -> Result<()> {
    let stamp = root.join("profile-version");
    let last = match fs::read_to_string(&stamp) {
        Ok(s) => Some(s),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    let parse = |s: &str| {
        s.trim()
            .split('.')
            .map(str::parse::<u32>)
            .collect::<std::result::Result<Vec<_>, _>>()
    };
    if let Some(old) = last.as_deref() {
        if parse(old)? >= parse(version)? {
            return Ok(());
        }
    }
    if root.join("presets.json").try_exists()? {
        let folder = root.join("Backups");
        fs::create_dir_all(&folder)?;
        let archive = folder.join(format!("Before-{version}.ltbackup"));
        if !archive.try_exists()? {
            archive::export(root, &archive)?;
        }
    }
    atomic(&stamp, version.as_bytes())
}

#[cfg(test)]
#[test]
fn failed_last_write_restores_settings_and_removes_staged_art() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let root = dir.path();
    let current = Book::new(Default::default());
    let original = serde_json::to_vec(&current)?;
    fs::write(root.join("presets.json"), &original)?;
    let media = tempfile::tempdir_in(root)?;
    fs::write(media.path().join("new.png"), [1])?;
    let session = Session {
        id: String::new(),
        current: current.clone(),
        incoming: archive::folder(root)?,
        media,
        pending: None,
    };
    let result = install(root, &session, &current, |path, data| {
        ensure!(!path.ends_with("presets.json"), "Simulated write failure");
        atomic(path, data)
    });
    assert!(result.is_err());
    assert_eq!(fs::read(root.join("presets.json"))?, original);
    for path in [
        "media/new.png",
        "audio.json",
        "integrations.json",
        "windows.json",
        JOURNAL,
    ] {
        assert!(!root.join(path).exists());
    }
    Ok(())
}
