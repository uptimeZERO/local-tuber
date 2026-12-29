use super::*;
use crate::server::{router, Snapshot, HOST};
use axum::{
    body::{to_bytes, Body},
    http::Request,
};
use tokio::sync::watch;
use tower::ServiceExt;
pub(super) fn open(root: &Path) -> Library {
    Library::open(
        root.into(),
        watch::channel(Snapshot::default()).0,
        Thresholds {
            start: -30,
            ..Default::default()
        },
        &mut Default::default(),
    )
    .unwrap()
}
pub(super) fn change(lib: &Library, edit: Edit) -> Result<View> {
    let active = lib.view().book.current().id.clone();
    lib.edit(&active, &lib.view().book.global().id, edit)
        .map(|(view, _)| view)
}
fn import(lib: &Library) -> String {
    let original = lib.root.join("example.png");
    fs::write(&original, include_bytes!("../../icons/32x32.png")).unwrap();
    let candidate = lib.import(&original).unwrap();
    fs::remove_file(original).unwrap();
    let url = candidate.url;
    assert!(lib.media(filename(&url).unwrap()).is_none());
    change(
        lib,
        Edit::Set {
            slot: Slot::Idle,
            url: Some(url.clone()),
        },
    )
    .unwrap();
    url
}
#[test]
fn migrate_old_pairs_with_the_active_thresholds() {
    let temp = tempfile::tempdir().unwrap();
    let old = serde_json::json!({
    "version":1,"active":1,"port":17991,
    "effects":[{"id":"fx","name":"Glow","settings":Effects::default()}],
    "presets":[
      {"id":"a","name":"First","art":Art::default(),"thresholds":Thresholds::default()},
      {"id":"b","name":"Second","effect":"fx","art":Art::default(),"thresholds":{"start":-25,"stop":-40,"hold":320}}
    ]});
    fs::write(temp.path().join("presets.json"), old.to_string()).unwrap();
    let lib = open(temp.path());
    let book = lib.view().book;
    assert_eq!(book.global().name, "Second");
    assert_eq!(book.current().id, "b");
    assert_eq!(book.global().effect.as_deref(), Some("fx"));
    let first = change(
        &lib,
        Edit::SwitchGlobal {
            id: book.globals[0].id.clone(),
        },
    )
    .unwrap()
    .book;
    assert_eq!(first.current().id, "a");
    assert_eq!(first.profile(), None);
    assert_eq!(first.thresholds.hold, 320);
    lib.flush(None).unwrap();
    let reopened = open(temp.path()).view().book;
    assert_eq!(reopened.version, 2);
    assert_eq!(reopened.thresholds.start, -25);
    assert_eq!(reopened.globals[1].effect.as_deref(), Some("fx"));
}

#[test]
fn globals_share_libraries_and_keep_independent_pairings() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    assert!(change(&lib, Edit::DeleteGlobal).is_err());
    change(&lib, Edit::Create { name: "Cat".into() }).unwrap();
    let first = change(
        &lib,
        Edit::CopyEffect {
            name: "Glow".into(),
        },
    )
    .unwrap()
    .book;
    let new = change(
        &lib,
        Edit::CreateGlobal {
            name: "Other".into(),
        },
    )
    .unwrap()
    .book;
    assert_eq!(new.current().name, "Default");
    assert_eq!(new.profile(), None);
    assert_eq!(new.effects.len(), 1);
    assert_eq!(new.presets.len(), 2);
    change(
        &lib,
        Edit::Switch {
            id: first.current().id.clone(),
        },
    )
    .unwrap();
    assert!(lib
        .edit(&first.current().id, &first.global().id, Edit::Delete)
        .is_err());
    change(
        &lib,
        Edit::ChooseEffect {
            id: first.global().effect.clone(),
        },
    )
    .unwrap();
    let copy = change(
        &lib,
        Edit::DuplicateGlobal {
            name: "Copy".into(),
        },
    )
    .unwrap()
    .book;
    assert_eq!(copy.current().id, first.current().id);
    assert_eq!(copy.global().effect, first.global().effect);
    change(&lib, Edit::ChooseEffect { id: None }).unwrap();
    let restored = change(
        &lib,
        Edit::SwitchGlobal {
            id: first.global().id.clone(),
        },
    )
    .unwrap()
    .book;
    assert_eq!(restored.global().effect, first.global().effect);
    assert!(change(
        &lib,
        Edit::RenameGlobal {
            name: " other ".into()
        }
    )
    .is_err());
    let deleted = change(&lib, Edit::DeleteGlobal).unwrap().book;
    assert_eq!(deleted.effects.len(), 1);
    assert_eq!(deleted.presets.len(), 2);
    change(&lib, Edit::DeleteEffect).unwrap();
    let fallback = change(&lib, Edit::Delete).unwrap().book;
    assert!(fallback
        .globals
        .iter()
        .all(|g| g.character == new.current().id && g.effect.is_none()));
    assert!(fallback.valid());
}

#[test]
fn legacy_characters_load_with_default_effects() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    lib.save_port(18765).unwrap();
    let book = change(
        &lib,
        Edit::Rename {
            name: "Original".into(),
        },
    )
    .unwrap()
    .book;
    let mut legacy = serde_json::json!(book);
    legacy["version"] = 1.into();
    legacy.as_object_mut().unwrap().remove("globals");
    legacy["presets"][0]["thresholds"] = serde_json::json!(book.thresholds);
    legacy.as_object_mut().unwrap().remove("effects");
    legacy["presets"][0]
        .as_object_mut()
        .unwrap()
        .remove("effect");
    drop(lib);
    let file = temp.path().join("presets.json");
    fs::write(&file, legacy.to_string()).unwrap();
    let restored = open(temp.path()).view().book;
    assert_eq!(restored.current().name, "Original");
    assert_eq!(restored.port, 18765);
    assert!(restored.global().effect.is_none());
    assert_eq!(
        serde_json::json!(restored.settings()),
        serde_json::json!(Effects::default())
    );
    assert_eq!(fs::read_to_string(file).unwrap(), legacy.to_string());
}

#[test]
fn default_effects_are_protected_and_custom_profiles_survive_restart() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    let original = lib.view().book.current().id.clone();
    assert!(change(&lib, Edit::DeleteEffect).is_err());
    let edit = || {
        let mut settings = serde_json::json!(Effects::default());
        settings["motion"] = false.into();
        Edit::Effects {
            settings: serde_json::from_value(settings).unwrap(),
        }
    };
    change(&lib, edit()).unwrap();
    change(&lib, edit()).unwrap();
    let defaults = change(&lib, Edit::ChooseEffect { id: None }).unwrap().book;
    assert_eq!(serde_json::json!(defaults.settings())["motion"], true);
    assert_eq!(defaults.effects.len(), 1);
    assert_eq!(defaults.effects[0].name, "Custom");
    change(&lib, edit()).unwrap();
    lib.flush(None).unwrap();
    drop(lib);
    let lib = open(temp.path());
    let book = lib.view().book;
    assert_eq!(book.current().id, original);
    assert_eq!(book.effects[book.profile().unwrap()].name, "Custom 2");
    assert_eq!(serde_json::json!(book.settings())["motion"], false);
    change(
        &lib,
        Edit::CopyEffect {
            name: "Still".into(),
        },
    )
    .unwrap();
    change(
        &lib,
        Edit::Duplicate {
            name: "Second".into(),
        },
    )
    .unwrap();
    let deleted = change(&lib, Edit::DeleteEffect).unwrap().book;
    assert!(deleted.globals.iter().all(|p| p.effect.is_none()));
    assert_eq!(deleted.effects.len(), 2);
}

#[test]
fn duplicate_restore_clear_and_collect() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    let url = import(&lib);
    let file = lib.file(&url).unwrap();
    let id = lib.view().book.current().id.clone();
    assert!(change(&lib, Edit::Delete).is_err());
    assert!(change(
        &lib,
        Edit::Create {
            name: " default ".into()
        }
    )
    .is_err());
    assert!(change(&lib, Edit::Rename { name: " ".into() }).is_err());
    change(
        &lib,
        Edit::Duplicate {
            name: "Second".into(),
        },
    )
    .unwrap();
    change(
        &lib,
        Edit::Rename {
            name: "Copy".into(),
        },
    )
    .unwrap();
    let settings = Thresholds {
        start: -22,
        stop: -36,
        hold: 40,
    };
    change(&lib, Edit::Thresholds { value: settings }).unwrap();
    lib.flush(None).unwrap();
    let lib = open(temp.path());
    assert_eq!(lib.view().book.current().name, "Copy");
    assert!(lib.thresholds() == settings);
    assert_eq!(lib.view().book.current().art.idle.as_ref(), Some(&url));
    change(
        &lib,
        Edit::Set {
            slot: Slot::Idle,
            url: None,
        },
    )
    .unwrap();
    lib.flush(None).unwrap();
    assert!(file.exists());
    change(&lib, Edit::Switch { id }).unwrap();
    assert!(lib.thresholds() == settings);
    change(&lib, Edit::Delete).unwrap();
    lib.flush(None).unwrap();
    assert!(!file.exists());
    change(&lib, Edit::Create { name: "New".into() }).unwrap();
    assert_eq!(lib.view().book.current().art, Art::default());
    assert!(lib.thresholds() == settings);
}
#[test]
fn rejects_invalid_and_restores_default() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    let bad = temp.path().join("fake.png");
    fs::write(&bad, b"not png").unwrap();
    assert!(lib.import(&bad).is_err());
    assert!(change(
        &lib,
        Edit::Set {
            slot: Slot::Idle,
            url: Some("/media/../audio.json".into())
        }
    )
    .is_err());
    assert_eq!(lib.view().book.current().art, Art::default());
    fs::write(temp.path().join("presets.json"), b"{}").unwrap();
    assert_eq!(open(temp.path()).view().book.current().name, "Default");
}
#[test]
fn shared_media_and_server_port_survive_preset_changes() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    let url = import(&lib);
    lib.save_port(18765).unwrap();
    change(
        &lib,
        Edit::Create {
            name: "Another".into(),
        },
    )
    .unwrap();
    change(
        &lib,
        Edit::Set {
            slot: Slot::Speaking,
            url: Some(url.clone()),
        },
    )
    .unwrap();
    let original = lib.view().book.presets[0].id.clone();
    change(&lib, Edit::Switch { id: original }).unwrap();
    change(&lib, Edit::Delete).unwrap();
    lib.flush(None).unwrap();
    let restored = open(temp.path());
    assert_eq!(restored.port(), 18765);
    assert!(restored.media(filename(&url).unwrap()).is_some());
}
#[tokio::test]
async fn transparent_webm_survives_import_and_range_requests() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/alpha.webm");
    let candidate = lib.import(&fixture).unwrap();
    assert_eq!(candidate.alpha, Some(true));
    let url = candidate.url;
    change(
        &lib,
        Edit::Set {
            slot: Slot::Idle,
            url: Some(url.clone()),
        },
    )
    .unwrap();
    let app = router(lib.feed.clone(), lib, Default::default());
    let req = Request::get(url)
        .header("host", HOST)
        .header("range", "bytes=0-31")
        .body(Body::empty())
        .unwrap();
    let response = app.oneshot(req).await.unwrap();
    assert_eq!(response.status(), 206);
    assert_eq!(response.headers()["content-type"], "video/webm");
    assert_eq!(
        &to_bytes(response.into_body(), 32).await.unwrap()[..],
        &fs::read(fixture).unwrap()[..32]
    );
}
#[tokio::test]
async fn media_ranges_and_scope() {
    let temp = tempfile::tempdir().unwrap();
    let lib = open(temp.path());
    let url = import(&lib);
    let app = router(lib.feed.clone(), lib, Default::default());
    let fetch = |method: &str, url: &str, range: &str| {
        let mut req = Request::builder()
            .method(method)
            .uri(url)
            .header("host", HOST);
        if !range.is_empty() {
            req = req.header("range", range)
        }
        app.clone().oneshot(req.body(Body::empty()).unwrap())
    };
    let file = fetch("GET", &url, "").await.unwrap();
    assert_eq!(file.status(), 200);
    assert_eq!(file.headers()["content-type"], "image/png");
    let part = fetch("GET", &url, "bytes=1-3").await.unwrap();
    assert_eq!(part.status(), 206);
    assert_eq!(&to_bytes(part.into_body(), 3).await.unwrap()[..], b"PNG");
    let head = fetch("HEAD", &url, "").await.unwrap();
    assert_eq!(head.status(), 200);
    assert!(to_bytes(head.into_body(), 0).await.unwrap().is_empty());
    for url in [
        "/media/../audio.json",
        "/media/..%2Faudio.json",
        "/media/..%5Caudio.json",
        "/media/00000000-0000-0000-0000-000000000000.png",
    ] {
        assert_eq!(fetch("GET", url, "").await.unwrap().status(), 404);
    }
}
