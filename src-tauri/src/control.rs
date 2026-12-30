//! Local automation is a separate listener. Nothing in the overlay router has access to it.
use crate::{
    audio::Audio,
    library::{
        actions::{Command, Target},
        Library,
    },
};
use axum::{
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive},
        IntoResponse, Response, Sse,
    },
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    convert::Infallible,
    net::TcpListener,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager};
use tokio_stream::{wrappers::BroadcastStream, StreamExt};
use uuid::Uuid;

const HOST: &str = "127.0.0.1:17832";
const SAVE: &str = "Could not save integration settings.";
#[derive(Clone, Serialize, Deserialize)]
struct Client {
    id: String,
    name: String,
    audio: bool,
    digest: Option<[u8; 32]>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub(crate) struct Config {
    enabled: bool,
    clients: Vec<Client>,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Change {
    Read,
    Enable { enabled: bool },
    Add { name: String, audio: bool },
    Revoke { id: String },
    Issue { id: String },
}
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Permission {
    pub name: String,
    pub audio: bool,
}

impl Client {
    fn issue(&mut self) -> String {
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        self.digest = Some(Sha256::digest(token.as_bytes()).into());
        token
    }
}
impl Config {
    fn add(&mut self, name: &str, audio: bool) -> Result<&mut Client, &'static str> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 48 || name.chars().any(char::is_control) {
            return Err("Enter a client name of 1 to 48 characters.");
        }
        if self.clients.len() >= 32 {
            return Err("Revoke an unused client first.");
        }
        if self
            .clients
            .iter()
            .any(|c| c.name.to_lowercase() == name.to_lowercase())
        {
            return Err("Choose a different client name.");
        }

        self.clients.push(Client {
            id: Uuid::new_v4().to_string(),
            name: name.into(),
            audio,
            digest: None,
        });
        Ok(self.clients.last_mut().unwrap())
    }
    pub(crate) fn permissions(&self) -> Vec<Permission> {
        self.clients
            .iter()
            .map(|c| Permission {
                name: c.name.clone(),
                audio: c.audio,
            })
            .collect()
    }
    pub(crate) fn restored(clients: &[Permission]) -> anyhow::Result<Self> {
        let mut result = Self::default();
        for client in clients {
            result
                .add(&client.name, client.audio)
                .map_err(anyhow::Error::msg)?;
        }
        Ok(result)
    }
    fn update(&mut self, change: Change) -> Result<Option<String>, &'static str> {
        match change {
            Change::Enable { enabled } => self.enabled = enabled,
            Change::Add { name, audio } => return Ok(Some(self.add(&name, audio)?.issue())),
            Change::Issue { id } => {
                let client = self
                    .clients
                    .iter_mut()
                    .find(|c| c.id == id && c.digest.is_none())
                    .ok_or("Select an imported client without a token.")?;
                return Ok(Some(client.issue()));
            }
            Change::Revoke { id } => self.clients.retain(|c| c.id != id),
            Change::Read => {}
        }
        Ok(None)
    }
    fn authorize(&self, headers: &HeaderMap) -> Result<&Client, StatusCode> {
        if headers.get(header::HOST).is_none_or(|h| h != HOST)
            || headers.contains_key(header::ORIGIN)
            || headers.contains_key("sec-fetch-site")
        {
            return Err(StatusCode::FORBIDDEN);
        }
        let token = headers
            .get(header::AUTHORIZATION)
            .and_then(|h| h.to_str().ok())
            .and_then(|s| s.strip_prefix("Bearer "))
            .filter(|t| t.len() == 64)
            .ok_or(StatusCode::UNAUTHORIZED)?;
        let digest: [u8; 32] = Sha256::digest(token.as_bytes()).into();
        self.clients
            .iter()
            .find(|c| self.enabled && c.digest == Some(digest))
            .ok_or(StatusCode::UNAUTHORIZED)
    }
}
struct Service {
    path: PathBuf,
    config: Arc<Mutex<Config>>,
    server: Option<tauri::async_runtime::JoinHandle<()>>,
    problem: Option<&'static str>,
}

pub fn shutdown(app: &AppHandle) {
    app.state::<Mutex<Service>>().lock().unwrap().stop();
    let _ = app.state::<Library>().events.send(Value::Null);
}

pub fn setup(
    app: &tauri::App,
    root: PathBuf,
    recovery: &mut crate::lifecycle::Recovery,
) -> std::io::Result<()> {
    let path = root.join("integrations.json");
    let config: Config = recovery
        .read(&path, |bytes| serde_json::from_slice(bytes).ok())?
        .unwrap_or_default();
    let mut service = Service {
        path,
        config: Arc::new(Mutex::new(config.clone())),
        server: None,
        problem: None,
    };
    if config.enabled {
        if let Err(e) = service.start(app.handle()) {
            service.problem = Some(e);
            service.config.lock().unwrap().enabled = false;
        }
    }
    app.manage(Mutex::new(service));
    Ok(())
}

impl Service {
    fn start(&mut self, app: &AppHandle) -> Result<(), &'static str> {
        let socket = TcpListener::bind(HOST)
            .and_then(|s| {
                s.set_nonblocking(true)?;
                Ok(s)
            })
            .map_err(|_| "Port 17832 is unavailable. Free it and enable integrations again.")?;
        let router = Router::new()
            .route("/v1", post(command))
            .route("/v1/events", get(events))
            .layer(DefaultBodyLimit::max(4096))
            .with_state(Api {
                app: app.clone(),
                config: self.config.clone(),
            });
        self.server = Some(tauri::async_runtime::spawn(async move {
            if let Ok(listener) = tokio::net::TcpListener::from_std(socket) {
                let _ = axum::serve(listener, router).await;
            }
        }));
        self.problem = None;
        Ok(())
    }
    fn stop(&mut self) {
        if let Some(task) = self.server.take() {
            task.abort();
        }
        // Invalidate existing HTTP keep-alive connections even after a quick restart.
        let stopped = {
            let mut old = self.config.lock().unwrap();
            old.enabled = false;
            old.clone()
        };
        self.config = Arc::new(Mutex::new(stopped));
    }
    fn save(&self, config: &Config) -> Result<(), &'static str> {
        let mut file =
            tempfile::NamedTempFile::new_in(self.path.parent().unwrap()).map_err(|_| SAVE)?;
        serde_json::to_writer(&mut file, config).map_err(|_| SAVE)?;
        file.as_file().sync_all().map_err(|_| SAVE)?;
        file.persist(&self.path).map_err(|_| SAVE)?;
        Ok(())
    }
}

#[tauri::command]
pub fn integrations(window: tauri::WebviewWindow, change: Change) -> Result<Value, &'static str> {
    if window.label() != "settings" {
        return Err("Open Settings to manage clients.");
    }
    let app = window.app_handle();
    let service = app.state::<Mutex<Service>>();
    let mut service = service.lock().unwrap();
    let mut config = service.config.lock().unwrap().clone();
    let mut token = None;
    if !matches!(change, Change::Read) {
        let previous = config.enabled;
        token = config.update(change)?;
        if !previous && config.enabled {
            service.start(app)?;
        }
        if let Err(e) = service.save(&config) {
            if !previous && config.enabled {
                service.stop();
            }
            return Err(e);
        }
        *service.config.lock().unwrap() = config.clone();
        if previous && !config.enabled {
            service.stop();
        }
        let _ = app.state::<Library>().events.send(Value::Null);
    }
    let clients = config
        .clients
        .iter()
        .map(|c| json!({"name":c.name,"audio":c.audio,"id":c.id,"pending":c.digest.is_none()}))
        .collect::<Vec<_>>();
    let executable = std::env::current_exe().ok();
    Ok(
        json!({"executable":executable,"enabled":config.enabled,"clients":clients,"token":token,"problem":service.problem}),
    )
}

#[derive(Clone)]
struct Api {
    app: AppHandle,
    config: Arc<Mutex<Config>>,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Request {
    List,
    Status,
    Select { target: Target },
    Action { command: Command },
    Mute { muted: bool },
}

async fn command(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(request): Json<Request>,
) -> Result<Response, StatusCode> {
    let config = api.config.lock().unwrap();
    let client = config.authorize(&headers)?;
    if matches!(request, Request::Mute { .. }) && !client.audio {
        return Err(StatusCode::FORBIDDEN);
    }
    let result = execute(&api.app, request);
    let (code, body) = match result {
        Ok(value) => (StatusCode::OK, value),
        Err(error) => (StatusCode::BAD_REQUEST, json!({"error":error})),
    };
    Ok((code, [(header::CACHE_CONTROL, "no-store")], Json(body)).into_response())
}

// A settings test uses a saved client's permissions without retrieving a secret.
#[tauri::command]
pub fn test_control(
    window: tauri::WebviewWindow,
    client_id: String,
    request: Request,
) -> Result<Value, &'static str> {
    if window.label() != "settings" {
        return Err("Open Settings to test actions.");
    }
    let app = window.app_handle();
    let service = app.state::<Mutex<Service>>();
    let service = service.lock().unwrap();
    let config = service.config.lock().unwrap();
    if !config.enabled {
        return Err("Enable integrations first.");
    }
    let client = config
        .clients
        .iter()
        .find(|c| c.id == client_id)
        .ok_or("Choose an existing client.")?;
    if matches!(request, Request::Mute { .. }) && !client.audio {
        return Err("This client does not have microphone mute permission.");
    }
    execute(app, request)
}

fn execute(app: &AppHandle, request: Request) -> Result<Value, &'static str> {
    let library = app.state::<Library>();
    let audio = app.state::<Audio>();
    match request {
        Request::List => Ok(library.catalog()),
        Request::Status => {
            let mut status = library.control_status();
            status["audio"] = audio.status();
            Ok(status)
        }
        Request::Select { target } => library.select(app, target).map(|_| json!({"ok":true})),
        Request::Action { command } => library.run(command).map(|key| json!({"ok":true,"key":key})),
        Request::Mute { muted } => audio.set_mute(muted).map(|_| json!({"ok":true})),
    }
}

async fn events(State(api): State<Api>, headers: HeaderMap) -> Result<Response, StatusCode> {
    let receiver = api.app.state::<Library>().events.subscribe();
    let id = api.config.lock().unwrap().authorize(&headers)?.id.clone();
    let stream = BroadcastStream::new(receiver)
        .map_while(move |event| {
            let config = api.config.lock().unwrap();
            if !config.enabled || !config.clients.iter().any(|c| c.id == id) {
                return None;
            }
            // A lagging subscriber must reconnect and refresh status.
            event.ok()
        })
        .filter(|v| !v.is_null())
        .map(|v| Ok::<_, Infallible>(Event::default().data(v.to_string())));
    Ok(Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response())
}

// Handle commands before Tauri's single-instance plugin can focus the main window.
#[tokio::main(flavor = "current_thread")]
pub async fn cli() -> ! {
    let code = match send().await {
        Ok(output) => {
            println!("{output}");
            0
        }
        Err(error) => {
            eprintln!("{error}");
            1
        }
    };
    std::process::exit(code)
}
fn cli_request(args: &[&str]) -> Result<String, &'static str> {
    fn target(kind: &str, id: &str) -> Value {
        let id = if kind == "effect" && id == "default" {
            None
        } else {
            Some(id)
        };
        json!({"kind":kind,"id":id})
    }
    let body = match args {
        [kind @ ("list" | "status")] => json!({"type":kind}),
        [mode @ ("mute" | "unmute")] => json!({"type":"mute","muted":*mode=="mute"}),
        ["select", kind, id] => json!({"type":"select","target":target(kind,id)}),
        ["start", kind, id, duration, options @ ..] => {
            let (overlap, replace) = match options {
                [] => ("queue", false),
                [mode @ ("queue" | "interrupt" | "pause")] => (*mode, false),
                [mode @ ("queue" | "interrupt" | "pause"), "replace"] if *kind == "effect" => {
                    (*mode, true)
                }
                _ => return Err("Choose queue, pause or interrupt. Only effects support replace."),
            };
            let seconds = duration
                .parse::<u32>()
                .map_err(|_| "Provide a duration in seconds.")?;
            json!({"type":"action","command":{"type":"start","target":target(kind,id),"seconds":seconds,"overlap":overlap,"replace":replace}})
        }
        ["cancel", key] => {
            let key = key.parse::<u64>().map_err(|_| "Provide an action key.")?;
            json!({"type":"action","command":{"type":"cancel","key":key}})
        }
        ["clear"] => json!({"type":"action","command":{"type":"clear"}}),
        [raw] if raw.starts_with('{') => return Ok(raw.to_string()),
        _ => return Err("Use --control with a command or JSON request."),
    };
    Ok(body.to_string())
}

async fn send() -> Result<String, String> {
    let token =
        std::env::var("LOCAL_TUBER_TOKEN").map_err(|_| "Set LOCAL_TUBER_TOKEN for this client.")?;
    let args = std::env::args().skip(2).collect::<Vec<_>>();
    let body = cli_request(&args.iter().map(String::as_str).collect::<Vec<_>>())?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|_| "Could not create local client.")?;
    let response = client
        .post(format!("http://{HOST}/v1"))
        .bearer_auth(token)
        .header(header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
        .map_err(|_| "Open Local Tuber and enable integrations.")?;
    let code = response.status();
    let text = response
        .text()
        .await
        .map_err(|_| "Could not read response.")?;
    if code.is_success() {
        Ok(text)
    } else {
        Err(format!("{code} {text}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credentials_survive_restart_without_storing_tokens() {
        let mut config = Config::default();
        let add = |name: &str| Change::Add {
            name: name.into(),
            audio: false,
        };
        let token = config.update(add("Example")).unwrap().unwrap();
        assert!(config.update(add(" example ")).is_err());
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HOST.parse().unwrap());
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {token}").parse().unwrap(),
        );
        assert!(config.authorize(&headers).is_err());
        config.update(Change::Enable { enabled: true }).unwrap();
        let saved = serde_json::to_string(&config).unwrap();
        assert!(!saved.contains(&token));
        let mut restored: Config = serde_json::from_str(&saved).unwrap();
        let mut imported = Config::restored(&restored.permissions()).unwrap();
        imported.enabled = true;
        assert!(imported.authorize(&headers).is_err());
        let issued_id = imported.clients[0].id.clone();
        let fresh = imported
            .update(Change::Issue {
                id: issued_id.clone(),
            })
            .unwrap()
            .unwrap();
        assert!(imported.update(Change::Issue { id: issued_id }).is_err());
        let mut fresh_headers = headers.clone();
        fresh_headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {fresh}").parse().unwrap(),
        );
        assert!(imported.authorize(&fresh_headers).is_ok());
        let client = restored.authorize(&headers).unwrap();
        assert!(!client.audio);
        let id = client.id.clone();
        for (name, value) in [
            ("host", "example.org"),
            ("origin", "null"),
            ("sec-fetch-site", "same-site"),
            ("authorization", "Bearer wrong"),
        ] {
            let mut invalid = headers.clone();
            invalid.insert(name, value.parse().unwrap());
            assert!(restored.authorize(&invalid).is_err());
        }
        restored.update(Change::Revoke { id }).unwrap();
        assert!(restored.authorize(&headers).is_err());
    }

    #[test]
    fn cli_uses_the_same_restricted_commands() {
        let args = ["start", "effect", "default", "10", "pause", "replace"];
        let body: Value = serde_json::from_str(&cli_request(&args).unwrap()).unwrap();
        assert_eq!(body["command"]["replace"], true);
        assert_eq!(body["command"]["overlap"], "pause");
        assert!(cli_request(&["start", "global", "id", "10", "pause", "replace"]).is_err());
        for args in [
            &["select", "character", "test"][..],
            &["start", "effect", "default", "5"],
            &["list"],
            &["status"],
            &["cancel", "4"],
            &["clear"],
            &["mute"],
            &["unmute"],
        ] {
            let body = cli_request(args).unwrap();
            serde_json::from_str::<Request>(&body).unwrap();
        }
        for body in [
            json!({"type":"edit"}),
            json!({"type":"start"}),
            json!({"type":"stop"}),
            json!({"type":"action","command":{"type":"latch"}}),
            json!({"type":"mute","muted":true,"port":1234}),
            json!({"type":"select","target":{"kind":"file","id":"path"}}),
        ] {
            assert!(serde_json::from_value::<Request>(body).is_err());
        }
    }
}
