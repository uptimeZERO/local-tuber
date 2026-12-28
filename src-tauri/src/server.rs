use axum::{
    extract::{Path, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{
        sse::{Event, KeepAlive},
        Html, IntoResponse, Response, Sse,
    },
    routing::get,
    Router,
};
use include_dir::{include_dir, Dir};
use serde::Serialize;
use std::convert::Infallible;
use tokio::sync::watch;
use tokio_stream::{wrappers::WatchStream, StreamExt};

#[cfg(test)]
pub const HOST: &str = "127.0.0.1:17831";
static BUNDLE: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../overlay-dist");

#[derive(Clone, Default, Serialize)]
pub struct Snapshot {
    pub effects: crate::effects::Effects,
    pub drive: u8,
    pub art: crate::library::Art,
    pub speaking: bool,
    pub revision: u64,
}

pub type Feed = watch::Sender<Snapshot>;

async fn guard(State(host): State<String>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    if headers.get(header::HOST).is_none_or(|h| h != host.as_str())
        || headers
            .get(header::ORIGIN)
            .is_some_and(|h| h != format!("http://{host}").as_str())
        || headers
            .get("sec-fetch-site")
            .is_some_and(|h| h == "cross-site" || h == "same-site")
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(req).await;
    let h = response.headers_mut();
    h.insert(header::CONTENT_SECURITY_POLICY,"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'".parse().unwrap());
    h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    h.insert(
        "cross-origin-resource-policy",
        "same-origin".parse().unwrap(),
    );
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    response
}

async fn asset(Path(name): Path<String>) -> Response {
    if !name
        .bytes()
        .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    match BUNDLE.get_file(format!("static/{name}")) {
        Some(file) => (
            [(
                header::CONTENT_TYPE,
                mime_guess::from_path(name)
                    .first_or_octet_stream()
                    .to_string(),
            )],
            file.contents(),
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(Clone, Default)]
pub struct Viewers(std::sync::Arc<std::sync::atomic::AtomicUsize>);

impl Viewers {
    pub fn connected(&self) -> bool {
        self.0.load(std::sync::atomic::Ordering::Relaxed) > 0
    }
    fn subscribe(&self) -> Subscription {
        self.0.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Subscription(self.0.clone())
    }
}
struct Subscription(std::sync::Arc<std::sync::atomic::AtomicUsize>);
impl Drop for Subscription {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
    }
}

async fn events(State((feed, viewers)): State<(Feed, Viewers)>) -> impl IntoResponse {
    // Each new connection starts with a complete snapshot. Between revisions
    // only the normalised effect level can change.
    let subscription = viewers.subscribe();
    let mut revision = None;
    let stream = WatchStream::new(feed.subscribe()).map(move |state| {
        let _lease = &subscription;
        let event = if revision == Some(state.revision) {
            Event::default()
                .event("drive")
                .data(state.drive.to_string())
        } else {
            revision = Some(state.revision);
            Event::default().json_data(state).unwrap()
        };
        Ok::<_, Infallible>(event)
    });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

pub fn router(feed: Feed, library: crate::library::Library, viewers: Viewers) -> Router {
    let host = format!("127.0.0.1:{}", library.port());
    Router::new()
        .route(
            "/overlay",
            get(|| async { Html(include_str!("../../overlay-dist/overlay.html")) }),
        )
        .route("/static/{name}", get(asset))
        .route(
            "/media/{id}",
            get(move |Path(id): Path<String>, request: Request| {
                let file = library.media(&id);
                async move {
                    let Some(path) = file else {
                        return StatusCode::NOT_FOUND.into_response();
                    };
                    match tower_http::services::ServeFile::new(path)
                        .try_call(request)
                        .await
                    {
                        Ok(response) => response.into_response(),
                        Err(_) => StatusCode::NOT_FOUND.into_response(),
                    }
                }
            }),
        )
        .route("/events", get(events))
        .layer(middleware::from_fn_with_state(host, guard))
        .with_state((feed, viewers))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{to_bytes, Body};
    use tower::ServiceExt;
    async fn fetch(feed: &Feed, url: &str, host: &str, origin: &str) -> Response {
        let root = tempfile::tempdir().unwrap();
        let lib = crate::library::Library::open(
            root.path().into(),
            feed.clone(),
            Default::default(),
            &mut Default::default(),
        )
        .unwrap();
        router(feed.clone(), lib, Viewers::default())
            .oneshot(
                Request::builder()
                    .uri(url)
                    .header("host", host)
                    .header("origin", origin)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
    }
    #[tokio::test]
    async fn only_live_overlay_streams_protect_close() {
        let viewers = Viewers::default();
        let feed = watch::channel(Snapshot::default()).0;
        let _desktop = feed.subscribe();
        assert!(!viewers.connected());
        let first = events(State((feed.clone(), viewers.clone())))
            .await
            .into_response();
        let second = events(State((feed, viewers.clone()))).await.into_response();
        assert!(viewers.connected());
        drop(first);
        assert!(viewers.connected());
        drop(second);
        assert!(!viewers.connected());
    }

    #[tokio::test]
    async fn serves_only_overlay() {
        let feed = watch::channel(Snapshot::default()).0;
        let origin = format!("http://{HOST}");
        for url in [
            "/",
            "/index.html",
            "/static/..%2Findex.html",
            "/static/..%5Cindex.html",
            "/media/abc",
        ] {
            assert!(!fetch(&feed, url, HOST, &origin).await.status().is_success())
        }
        assert_eq!(
            fetch(&feed, "/overlay", "foreign", &origin).await.status(),
            403
        );
        assert_eq!(
            fetch(&feed, "/events", HOST, "https://foreign")
                .await
                .status(),
            403
        );
        let response = fetch(&feed, "/overlay", HOST, &origin).await;
        assert_eq!(response.status(), 200);
        let html =
            String::from_utf8(to_bytes(response.into_body(), 10000).await.unwrap().into()).unwrap();
        assert!(html.contains("/static/"));
        for path in html.split('"').filter(|s| s.starts_with("/static/")) {
            assert_eq!(fetch(&feed, path, HOST, &origin).await.status(), 200);
        }
    }

    #[tokio::test]
    async fn snapshots_are_public_and_resume_at_latest() {
        let feed = watch::channel(Snapshot::default()).0;
        for revision in 0..2 {
            let mut stream = fetch(&feed, "/events", HOST, &format!("http://{HOST}"))
                .await
                .into_body()
                .into_data_stream();
            let chunk = stream.next().await.unwrap().unwrap();
            let data = std::str::from_utf8(&chunk)
                .unwrap()
                .trim()
                .strip_prefix("data:")
                .unwrap();
            assert_eq!(
                serde_json::from_str::<serde_json::Value>(data).unwrap(),
                serde_json::json!({"revision":revision,"speaking":revision==1,"art":{"idle":"cat-idle","speaking":"cat-speaking"},"drive":0,"effects":crate::effects::Effects::default()})
            );
            feed.send_modify(|s| s.drive = 53);
            let level = stream.next().await.unwrap().unwrap();
            assert_eq!(
                std::str::from_utf8(&level).unwrap().replace(' ', ""),
                "event:drive\ndata:53\n\n"
            );
            feed.send_replace(Snapshot {
                revision: 1,
                speaking: true,
                art: Default::default(),
                ..Default::default()
            });
        }
    }
}
