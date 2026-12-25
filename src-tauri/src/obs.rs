use crate::audio::Input;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::ErrorKind,
    net::{SocketAddr, TcpStream},
    time::{Duration, Instant},
};
use tungstenite::{Error, Message, WebSocket};

// Inputs, Scenes, Config, General and opt-in InputVolumeMeters.
const SUBSCRIPTIONS: u32 = (1 << 16) | 15;
#[derive(Debug, PartialEq)]
pub enum Failure {
    Auth,
    Lost,
}
type Result<T> = std::result::Result<T, Failure>;

fn authenticate(password: &str, auth: &Value) -> Result<String> {
    let hash =
        |a: &str, b: &str| STANDARD.encode(Sha256::digest([a.as_bytes(), b.as_bytes()].concat()));
    let salt = auth["salt"].as_str().ok_or(Failure::Lost)?;
    let challenge = auth["challenge"].as_str().ok_or(Failure::Lost)?;
    Ok(hash(&hash(password, salt), challenge))
}

fn name(v: &Value) -> &str {
    v["inputName"].as_str().unwrap_or_default()
}
fn uuid(v: &Value) -> &str {
    v["inputUuid"].as_str().unwrap_or_default()
}
fn matches(input: &Input, v: &Value) -> bool {
    if !input.id.is_empty() && !uuid(v).is_empty() {
        input.id == uuid(v)
    } else {
        input.name == name(v)
    }
}

fn meter(v: &Value, input: &Input) -> Option<f32> {
    let entry = v["inputs"].as_array()?.iter().find(|x| matches(input, x))?;
    // OBS sends magnitude, output peak and input peak for each channel.
    entry["inputLevelsMul"]
        .as_array()?
        .iter()
        .filter_map(|c| c[1].as_f64().map(|n| n as f32))
        .filter(|x| x.is_finite() && *x >= 0.)
        .reduce(f32::max)
}

pub struct Obs {
    ws: WebSocket<TcpStream>,
    pub inputs: Vec<Input>,
    pub selected: Option<Input>,
    pub muted: Option<bool>,
    pub ready: bool,
    pending: HashMap<String, Input>,
    next: u64,
    last: Instant,
    refresh: Instant,
}
impl Obs {
    pub fn connect(port: u16, password: &str, selected: Option<Input>) -> Result<Self> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(750))
            .map_err(|_| Failure::Lost)?;
        let timeout = Some(Duration::from_secs(2));
        stream
            .set_read_timeout(timeout)
            .map_err(|_| Failure::Lost)?;
        stream
            .set_write_timeout(timeout)
            .map_err(|_| Failure::Lost)?;
        let (ws, _) =
            tungstenite::client(format!("ws://{addr}"), stream).map_err(|_| Failure::Lost)?;
        let mut obs = Self {
            ws,
            inputs: vec![],
            selected,
            muted: None,
            ready: false,
            pending: HashMap::new(),
            next: 0,
            last: Instant::now(),
            refresh: Instant::now(),
        };
        let hello = obs.read()?.ok_or(Failure::Lost)?;
        if hello["op"] != 0 {
            return Err(Failure::Lost);
        }
        let mut identify = json!({"rpcVersion":1,"eventSubscriptions":SUBSCRIPTIONS});
        if let Some(auth) = hello["d"].get("authentication") {
            identify["authentication"] = authenticate(password, auth)?.into();
        }
        obs.send(json!({"op":1,"d":identify}))?;
        if obs.read()?.ok_or(Failure::Lost)?["op"] != 2 {
            return Err(Failure::Lost);
        }
        obs.ws
            .get_mut()
            .set_read_timeout(Some(Duration::from_millis(12)))
            .map_err(|_| Failure::Lost)?;
        obs.discover()?;
        Ok(obs)
    }
    fn send(&mut self, v: Value) -> Result<()> {
        self.ws
            .send(Message::text(v.to_string()))
            .map_err(|_| Failure::Lost)
    }
    fn read(&mut self) -> Result<Option<Value>> {
        match self.ws.read() {
            Ok(Message::Text(t)) => {
                self.last = Instant::now();
                serde_json::from_str(&t)
                    .map(Some)
                    .map_err(|_| Failure::Lost)
            }
            Ok(Message::Close(Some(c))) if u16::from(c.code) == 4009 => Err(Failure::Auth),
            Ok(Message::Ping(_) | Message::Pong(_)) => Ok(None),
            Err(Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                Ok(None)
            }
            _ => Err(Failure::Lost),
        }
    }
    fn request(&mut self, kind: &str, id: &str, data: Value) -> Result<()> {
        self.send(json!({"op":6,"d":{"requestType":kind,"requestId":id,"requestData":data}}))
    }
    fn discover(&mut self) -> Result<()> {
        self.ready = false;
        self.muted = None;
        self.pending.clear();
        self.inputs.clear();
        self.refresh = Instant::now();
        self.request("GetInputList", "list", json!({}))?;
        self.request("GetSpecialInputs", "special", json!({}))
    }
    fn probe(&mut self, input: Input) -> Result<()> {
        if input.name.is_empty()
            || self
                .inputs
                .iter()
                .chain(self.pending.values())
                .any(|i| i.name == input.name)
        {
            return Ok(());
        }
        self.next += 1;
        let id = self.next.to_string();
        self.request("GetInputMute", &id, json!({"inputName":input.name}))?;
        self.pending.insert(id, input);
        Ok(())
    }
    fn response(&mut self, d: &Value) -> Result<()> {
        let data = &d["responseData"];
        match d["requestId"].as_str().unwrap_or_default() {
            "list" => {
                for i in data["inputs"].as_array().ok_or(Failure::Lost)? {
                    self.probe(Input {
                        id: uuid(i).into(),
                        name: name(i).into(),
                    })?;
                }
                self.ready = true;
            }
            "special" => {
                if let Some(map) = data.as_object() {
                    for n in map.values().filter_map(Value::as_str) {
                        self.probe(Input {
                            id: String::new(),
                            name: n.into(),
                        })?
                    }
                }
            }
            id => {
                if let Some(input) = self.pending.remove(id) {
                    if let Some(mute) = data["inputMuted"].as_bool() {
                        if self.selected.as_ref().is_some_and(|s| {
                            if !s.id.is_empty() && !input.id.is_empty() {
                                s.id == input.id
                            } else {
                                s.name == input.name
                            }
                        }) {
                            self.selected = Some(input.clone());
                            self.muted = Some(mute);
                        }
                        self.inputs.push(input);
                    }
                }
            }
        }
        Ok(())
    }
    pub fn poll(&mut self) -> Result<Option<f32>> {
        if self.last.elapsed() > Duration::from_secs(6) {
            return Err(Failure::Lost);
        }
        if self.refresh.elapsed() > Duration::from_secs(3) {
            self.refresh = Instant::now();
            if let Some(input) = self.selected.clone() {
                if self.muted.is_some() {
                    self.next += 1;
                    let id = self.next.to_string();
                    self.request("GetInputMute", &id, json!({"inputName":input.name}))?;
                    self.pending.insert(id, input);
                }
            }
            self.request("GetVersion", "heartbeat", json!({}))?;
        }
        let Some(v) = self.read()? else {
            return Ok(None);
        };
        let d = &v["d"];
        if v["op"] == 7 {
            let id = d["requestId"].as_str().unwrap_or_default();
            if let Some(input) = self.pending.get(id) {
                if self.inputs.contains(input) {
                    if self.selected.as_ref() == Some(input) {
                        self.muted = d["responseData"]["inputMuted"].as_bool()
                    }
                    self.pending.remove(id);
                    return Ok(None);
                }
            }
            self.response(d)?;
        }
        if v["op"] != 5 {
            return Ok(None);
        }
        let data = &d["eventData"];
        let selected = self.selected.as_ref().is_some_and(|s| matches(s, data));
        match d["eventType"].as_str().unwrap_or_default() {
            "InputVolumeMeters" if self.muted == Some(false) => {
                return Ok(self.selected.as_ref().and_then(|s| meter(data, s)))
            }
            "InputMuteStateChanged" if selected => self.muted = data["inputMuted"].as_bool(),
            "InputNameChanged" => {
                if let Some(s) = &mut self.selected {
                    if selected || (s.id.is_empty() && data["oldInputName"] == s.name) {
                        s.name = name(data).into()
                    }
                }
                self.discover()?;
            }
            "InputRemoved"
            | "InputCreated"
            | "CurrentSceneCollectionChanged"
            | "CurrentProgramSceneChanged" => self.discover()?,
            "ExitStarted" => return Err(Failure::Lost),
            _ => {}
        }
        Ok(None)
    }
}

#[test]
fn meter_matches_uuid_or_legacy_name_and_uses_loudest_output_peak() {
    let source = Input {
        id: "mic".into(),
        name: "Old name".into(),
    };
    let data = json!({"inputs":[
        {"inputName":"Old name","inputUuid":"game","inputLevelsMul":[[1,1,1]]},
        {"inputName":"New name","inputUuid":"mic","inputLevelsMul":[[0.1,0.2,1],[0.1,0.4,1]]}
    ]});
    assert_eq!(meter(&data, &source), Some(0.4));
    let legacy = json!({"inputs":[{"inputName":"Old name","inputLevelsMul":[[0.1,0.3,1]]}]});
    assert_eq!(meter(&legacy, &source), Some(0.3));
    assert_eq!(meter(&json!({"inputs":[]}), &source), None);
}

#[test]
#[ignore = "requires a dedicated OBS instance with a calibrated Signal source"]
fn live_obs() {
    let mut o = Obs::connect(
        std::env::var("TUBER_PORT").unwrap().parse().unwrap(),
        &std::env::var("TUBER_PASSWORD").unwrap(),
        Some(Input {
            name: "Signal".into(),
            id: String::new(),
        }),
    )
    .unwrap();
    let start = Instant::now();
    while start.elapsed().as_secs() < 5 {
        if let Some(peak) = o.poll().unwrap() {
            println!("Measured {peak}");
            assert!((peak - 0.125).abs() < 0.003);
            return;
        }
    }
    panic!("No calibrated sample received")
}
