use super::*;
use serde_json::{json, Value};
use std::net::{TcpListener, TcpStream};
use tungstenite::{
    protocol::{frame::coding::CloseCode, CloseFrame},
    Message, WebSocket,
};

#[test]
#[ignore = "requires an unlocked native credential store"]
fn native_credential_round_trip() {
    // Use a separate service and account so this cannot replace a saved OBS password.
    let service = format!("app.localtuber.test.{}", uuid::Uuid::new_v4());
    let account = format!("obs-{}", uuid::Uuid::new_v4());
    let entry = || keyring::Entry::new(&service, &account).unwrap();
    let secret = uuid::Uuid::new_v4().to_string();
    entry().set_password(&secret).unwrap();
    let restored = entry().get_password();
    entry().delete_credential().unwrap();
    assert!(restored.is_ok_and(|value| value == secret));
    assert!(matches!(
        entry().get_password(),
        Err(keyring::Error::NoEntry)
    ));
}

fn worker(dir: &Path) -> Worker {
    Worker {
        panel: Panel::default(),
        path: dir.join("audio.json"),
        source: None,
        detector: Detector::default(),
        db: FLOOR,
        feed: tokio::sync::watch::channel(Default::default()).0,
        origin: Instant::now(),
        password: String::new(),
        retry: None,
        backoff: 1,
    }
}
#[test]
fn settings_recovery_mute_and_switch() {
    let dir = tempfile::tempdir().unwrap();
    let mut w = worker(dir.path());
    w.panel.settings.mic = "test".into();
    w.password = "not-saved".into();
    w.detector
        .sample(Duration::ZERO, -32., Thresholds::default());
    w.publish();
    assert!(w.feed.borrow().speaking);
    w.action(Action::Mute);
    assert!(!w.feed.borrow().speaking);
    w.action(Action::Mode { mode: Mode::Obs });
    assert!(w.source.is_none() && !w.panel.settings.enabled);
    let saved = Settings::load(&w.path, &mut Default::default()).unwrap();
    assert!(saved.mode == Mode::Obs && saved.mute && saved.mic == "test");
    assert!(!fs::read_to_string(&w.path).unwrap().contains("not-saved"));
    fs::write(&w.path, b"{").unwrap();
    assert!(Settings::load(&w.path, &mut Default::default()).unwrap() == Settings::default());
}

type Socket = WebSocket<TcpStream>;

#[test]
fn denied_capture_and_obs_never_fall_back() {
    let dir = tempfile::tempdir().unwrap();
    let mut w = worker(dir.path());
    w.panel.settings.mic = "selected".into();
    w.start_with(|id| {
        assert_eq!(id, "selected");
        Err("permission denied")
    });
    assert_eq!(w.panel.status, "permission denied");
    assert!(!w.panel.active && !w.panel.speaking);
    w.panel.settings.mode = Mode::Obs;
    w.panel.settings.port = 0;
    w.start_with(|_| panic!("OBS opened the microphone"));
    assert!(w.retry.is_some());
}
fn read(ws: &mut Socket) -> Value {
    serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap()
}
fn send(ws: &mut Socket, v: Value) {
    ws.send(Message::text(v.to_string())).unwrap()
}
fn accept(listener: &TcpListener) -> Socket {
    let (client, _) = listener.accept().unwrap();
    client
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    let mut ws = tungstenite::accept(client).unwrap();
    send(
        &mut ws,
        json!({"op":0,"d":{"rpcVersion":1,"authentication":{"salt":"example","challenge":"value"}}}),
    );
    let auth = read(&mut ws);
    assert_eq!(auth["op"], 1);
    assert!(auth["d"]["authentication"].is_string());
    assert_eq!(
        auth["d"]["eventSubscriptions"].as_u64().unwrap() & 65544,
        65544
    );
    ws
}
fn connect(w: &mut Worker, port: u16) {
    w.action(Action::Mode { mode: Mode::Obs });
    w.panel.settings.obs = Some(Input {
        name: "Signal".into(),
        id: "redacted".into(),
    });
    w.action(Action::Start {
        port,
        password: Some("test".into()),
        remember: false,
    });
}
#[test]
fn authentication_stops_retries() {
    let dir = tempfile::tempdir().unwrap();
    let mut w = worker(dir.path());
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = std::thread::spawn(move || {
        let mut ws = accept(&listener);
        ws.close(Some(CloseFrame {
            code: CloseCode::Library(4009),
            reason: "Authentication failed".into(),
        }))
        .unwrap();
    });
    connect(&mut w, port);
    assert!(
        !w.panel.settings.enabled && w.retry.is_none() && w.panel.status.contains("authentication")
    );
    server.join().unwrap()
}
fn discover(ws: &mut Socket, muted: bool) {
    send(ws, json!({"op":2,"d":{}}));
    for _ in 0..4 {
        let req = read(ws);
        let d = &req["d"];
        let response = match d["requestType"].as_str().unwrap() {
            "GetInputList" => json!({"inputs":[{"inputUuid":"redacted","inputName":"Signal"}]}),
            "GetSpecialInputs" => json!({"mic1":"Aux"}),
            "GetInputMute" => json!({"inputMuted":muted}),
            _ => panic!("unexpected request"),
        };
        send(
            ws,
            json!({"op":7,"d":{"requestId":d["requestId"],"responseData":response}}),
        )
    }
}
fn until(w: &mut Worker, cond: impl Fn(&Worker) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(3);
    while !cond(w) {
        assert!(Instant::now() < deadline, "timed out in {}", w.panel.status);
        w.step()
    }
}
#[test]
fn meters_watchdog_and_reconnect() {
    let dir = tempfile::tempdir().unwrap();
    let mut w = worker(dir.path());
    w.feed.send_modify(|s| {
        let mut settings = json!(s.effects);
        settings["active"]=json!([{"kind":"shake","amount":{"base":20,"enabled":true,"influence":20},"speed":{"base":100,"enabled":false,"influence":20},"phase":0}]);
        s.effects = serde_json::from_value(settings).unwrap();
    });
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let (tx, rx) = mpsc::channel();
    let server = std::thread::spawn(move || {
        let mut ws = accept(&listener);
        discover(&mut ws, false);
        let sample: Value =
            serde_json::from_str(include_str!("../../fixtures/obs-meter.json")).unwrap();
        let mut other = sample.clone();
        other["d"]["eventData"]["inputs"][0]["inputUuid"] = "unrelated".into();
        send(&mut ws, other);
        send(&mut ws, sample.clone());
        rx.recv_timeout(Duration::from_secs(4)).unwrap();
        drop(ws);
        let mut ws = accept(&listener);
        discover(&mut ws, true);
        send(&mut ws, sample.clone());
        send(
            &mut ws,
            json!({"op":5,"d":{"eventType":"InputMuteStateChanged","eventData":{"inputUuid":"redacted","inputMuted":false}}}),
        );
        send(&mut ws, sample);
        send(
            &mut ws,
            json!({"op":5,"d":{"eventType":"InputRemoved","eventData":{"inputUuid":"redacted"}}}),
        );
        rx.recv_timeout(Duration::from_secs(4)).unwrap();
    });
    connect(&mut w, port);
    until(&mut w, |w| w.panel.inputs.len() == 2);
    w.step();
    assert!(!w.panel.speaking);
    until(&mut w, |w| w.panel.speaking);
    assert!((w.db + 18.062).abs() < 0.01);
    assert_eq!(w.feed.borrow().drive, 84);
    until(&mut w, |w| !w.panel.speaking);
    assert_eq!(w.db, FLOOR);
    assert_eq!(w.feed.borrow().drive, 0);
    tx.send(()).unwrap();
    until(&mut w, |w| w.retry.is_some());
    w.retry = Some(Instant::now());
    until(&mut w, |w| {
        w.panel.active && w.panel.inputs.len() == 2 && w.panel.status == "Muted in OBS"
    });
    w.step();
    assert!(!w.panel.speaking);
    until(&mut w, |w| w.panel.speaking);
    until(&mut w, |w| !w.panel.speaking);
    assert!(w.panel.inputs.is_empty());
    assert_eq!(w.feed.borrow().drive, 0);
    tx.send(()).unwrap();
    server.join().unwrap();
}

#[test]
fn remote_mute_is_idempotent_and_cannot_start_audio_or_change_obs() {
    let dir = tempfile::tempdir().unwrap();
    let mut w = worker(dir.path());
    w.action(Action::SetMute(true));
    assert!(!w.panel.active && !w.panel.settings.mute);
    w.panel.active = true;
    for value in [true, true, false, false] {
        w.action(Action::SetMute(value));
        assert_eq!(w.panel.muted, value);
    }
    w.panel.settings.mode = Mode::Obs;
    w.action(Action::SetMute(true));
    assert!(!w.panel.muted && !w.panel.settings.mute);
}
