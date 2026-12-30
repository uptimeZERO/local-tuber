use super::*;
use crate::effects::Effects;
use crate::library::{actions::Target, Preset};
use std::io::Read;

fn write(root: &Path, book: &Book) {
    fs::write(root.join("presets.json"), serde_json::to_vec(book).unwrap()).unwrap();
}
fn example() -> Book {
    let mut b = Book::new(Default::default());
    b.add_effect("Glow".into(), Effects::default());
    b.hotkeys=serde_json::from_value(json!({"enabled":true,"bindings":[
        {"shortcut":"Ctrl+Alt+F23","target":{"kind":"global","id":b.globals[0].id},"mode":"press","overlap":"queue","replace":false,"seconds":10}
    ]})).unwrap();
    b
}
#[test]
fn conflict_choices_relink_dependencies_and_do_not_mutate_source() {
    let current = example();
    let mut incoming = current.clone();
    incoming.presets[0].name = "DEFAULT".into();
    incoming.presets[0].art.idle = None;
    let mut settings = json!(incoming.effects[0].settings);
    settings["motion"] = json!(!settings["motion"].as_bool().unwrap());
    incoming.effects[0].settings = serde_json::from_value(settings).unwrap();
    let mut choices = Choices::from([("Shortcut-0".into(), true)]);
    let (both, conflicts) = merge(&current, incoming.clone(), &choices).unwrap();
    assert_eq!(conflicts.len(), 4);
    assert_eq!(both.globals[1].character, both.presets[1].id);
    assert_eq!(both.globals[1].effect.as_ref(), Some(&both.effects[1].id));
    assert_ne!(both.globals[0].id, both.globals[1].id);
    assert_eq!(both.active, 1);
    assert!(!both.hotkeys.enabled);
    assert!(
        matches!(&both.hotkeys.bindings[0].target,Target::Global(id) if id==&both.globals[1].id)
    );
    assert!(current.presets[0].art.idle.is_some());
    choices.insert("Character-0".into(), true);
    choices.insert("Effect-0".into(), true);
    let (overwrite, conflicts) = merge(&current, incoming, &choices).unwrap();
    assert_eq!(conflicts.len(), 2);
    assert_eq!(overwrite.globals.len(), 1);
    assert_eq!(overwrite.presets[0].id, current.presets[0].id);
    assert_eq!(overwrite.presets[0].art.idle, None);
    assert_eq!(overwrite.effects[0].id, current.effects[0].id);
}
#[test]
fn long_names_duplicate_ids_and_identical_profiles() {
    let mut current = example();
    current.presets[0].name = "猫".repeat(48);
    let (same, conflicts) = merge(&current, current.clone(), &Choices::new()).unwrap();
    assert!(conflicts.is_empty());
    assert_eq!(same.presets.len(), 1);
    let mut incoming = current.clone();
    incoming.presets[0].art.idle = None;
    current
        .presets
        .push(Preset::new(format!("{} (imported)", "猫".repeat(37))));
    let (result, _) = merge(&current, incoming.clone(), &Choices::new()).unwrap();
    assert!(result.presets[2].name.ends_with(" (imported 2)"));
    assert_eq!(result.presets[2].name.chars().count(), 48);
    incoming.presets[0].name = "Other".into();
    let (result, _) = merge(&current, incoming, &Choices::new()).unwrap();
    assert_ne!(result.presets[0].id, result.presets[2].id);
    assert_eq!(result.presets[2].name, "Other");
}

#[test]
fn archive_and_folder_restore_media_without_secrets() -> Result<()> {
    let source = tempfile::tempdir()?;
    let root = source.path();
    let mut b = example();
    let image = format!("{}.png", Uuid::new_v4());
    b.presets[0].art.idle = Some(format!("/media/{image}"));
    fs::create_dir(root.join("media"))?;
    fs::write(
        root.join("media").join(&image),
        include_bytes!("../../../icons/32x32.png"),
    )?;
    write(root, &b);
    let mut audio = json!(crate::audio::Settings::default());
    audio["enabled"] = json!(true);
    audio["remember"] = json!(true);
    fs::write(root.join("audio.json"), audio.to_string())?;
    fs::write(
        root.join("windows.json"),
        r#"{"scale":120,"main":{"x":1234,"y":42}}"#,
    )?;
    fs::write(root.join("integrations.json"),json!({"enabled":true,"clients":[{"id":"private","name":"Bot","audio":true,"digest":vec![47;32]}]}).to_string())?;
    let path = root.join("test.ltbackup");
    archive::export(root, &path)?;
    let mut zip = zip::ZipArchive::new(fs::File::open(&path)?)?;
    assert_eq!(zip.len(), 2);
    let mut text = String::new();
    zip.by_name("manifest.json")?.read_to_string(&mut text)?;
    assert!(!text.contains("digest") && !text.contains("private") && !text.contains("main"));
    for folder in [true, false] {
        let temp = tempfile::tempdir()?;
        let dest = temp.path();
        let current = Book::new(Default::default());
        write(dest, &current);
        let (incoming, media) =
            archive::stage(dest, &current, if folder { root } else { &path }, folder)?;
        let session = Session {
            id: String::new(),
            current,
            incoming,
            media,
            pending: None,
        };
        let (_, book) = session.review(&Choices::new())?;
        transaction::commit(dest, &session, &book)?;
        let restored = archive::folder(dest)?;
        assert_eq!(restored.scale, 120);
        assert!(restored.clients[0].audio);
        let audio: Value = archive::read(dest, "audio.json")?;
        assert_eq!(audio["enabled"], false);
        assert_eq!(audio["remember"], false);
        let clients: Value = archive::read(dest, "integrations.json")?;
        assert_eq!(clients["enabled"], false);
        assert!(clients["clients"][0]["digest"].is_null());
        assert_eq!(fs::read_dir(dest.join("media"))?.count(), 1);
        let (_, media) = archive::stage(dest, &book, &path, false)?;
        assert_eq!(fs::read_dir(media.path())?.count(), 0);
        assert!(!dest.join(".restore-rollback").exists());
    }
    Ok(())
}

#[test]
fn rejects_bad_references_missing_media_and_corrupt_archives() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let mut b = example();
    b.presets[0].art.idle = Some("/media/../../secret.png".into());
    write(root, &b);
    assert!(archive::folder(root).is_err());
    b.presets[0].art.idle = Some(format!("/media/{}.png", Uuid::new_v4()));
    write(root, &b);
    let path = root.join("test.ltbackup");
    fs::write(&path, "bad zip")?;
    assert!(archive::export(root, &path).is_err());
    assert_eq!(fs::read_to_string(&path)?, "bad zip");
    assert!(archive::stage(root, &b, &path, false).is_err());
    b.globals[0].character = "stale".into();
    assert!(validate_book(&b).is_err());
    Ok(())
}

#[test]
fn only_upgrades_create_backups_and_interrupted_restore_rolls_back() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    transaction::upgrade(root, "0.6.8")?;
    let book = example();
    write(root, &book);
    transaction::upgrade(root, "0.6.8")?;
    assert!(!root.join("Backups").exists());
    transaction::upgrade(root, "0.7.0")?;
    transaction::upgrade(root, "0.7.0")?;
    transaction::upgrade(root, "0.6.8")?;
    assert_eq!(fs::read_dir(root.join("Backups"))?.count(), 1);
    let old = root.join("Backups/Before-0.7.0.ltbackup");
    assert!(archive::stage(root, &book, &old, false).is_ok());
    let journal = root.join(".restore-rollback");
    fs::create_dir(&journal)?;
    write(&journal, &book);
    fs::write(journal.join("audio.json.absent"), [])?;
    fs::write(root.join("audio.json"), "incomplete")?;
    fs::write(root.join("presets.json"), "partial")?;
    transaction::recover(root)?;
    assert!(!root.join("audio.json").exists());
    assert_eq!(
        archive::folder(root)?.book.globals[0].id,
        book.globals[0].id
    );
    Ok(())
}
