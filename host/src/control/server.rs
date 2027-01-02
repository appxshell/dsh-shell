use std::{
    convert::Infallible,
    fs, io,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Json, Router,
    body::Body,
    extract::{self, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, patch, post},
};
use futures_util::stream;
use serde_json::Value;
use tokio::{net::UnixListener, sync::oneshot, task::JoinHandle, time::timeout};
use xshell_link_rust::{ChangeError, DevicePresence, Host, PairingCode, iroh::EndpointId};

use super::{KnownDevice, Offer, Refusal, Renaming, socket};
use crate::{
    StartError,
    service::{Service, Status},
};

/// How long a pairing code lets a device in: time to fetch the phone, and little for anyone else who sees it.
const LIFETIME: Duration = Duration::from_secs(5 * 60);
const STOP_WITHIN: Duration = Duration::from_secs(5);

#[derive(Clone)]
struct Running {
    service: Arc<Service>,
    link: Arc<Host>,
}

/// The end of the socket that the host answers on.
pub(crate) struct Server {
    path: PathBuf,
    /// The task that answers, and what ends it. `None` once it was stopped.
    answering: Mutex<Option<(oneshot::Sender<()>, JoinHandle<()>)>>,
}

impl Server {
    /// Starts to answer. link holds the folder by now, so a socket in it is one that a killed host left.
    pub(crate) fn start(
        folder: &Path,
        service: &Arc<Service>,
        link: &Arc<Host>,
    ) -> Result<Self, StartError> {
        let path = socket(folder);
        let listener = listen(folder, &path)?;
        let router = Router::new()
            .route("/status", get(status))
            .route("/pairing-codes", post(create_code))
            .route("/devices", get(devices))
            .route("/devices/{id}", patch(rename).delete(revoke))
            .with_state(Running {
                service: Arc::clone(service),
                link: Arc::clone(link),
            });
        let (stop, stopped) = oneshot::channel();
        let answering = tokio::spawn(async move {
            let stopped = async { _ = stopped.await };
            // It doesn't end by itself: a connection that fails is only that one's trouble.
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(stopped)
                .await;
        });
        Ok(Self {
            path,
            answering: Mutex::new(Some((stop, answering))),
        })
    }

    /// Takes no more requests, runs `last`, which ends what is still being answered, and waits for the end of the answers.
    /// They share the link host, which has the state folder for as long as they last.
    pub(crate) async fn stop(&self, last: impl Future<Output = ()>) {
        let answering = self
            .answering
            .lock()
            .expect("nothing panics with it")
            .take();
        let Some((stop, answering)) = answering else {
            return last.await;
        };
        // Without it, a program that asks hears that no host is running.
        let _ = fs::remove_file(&self.path);
        let _ = stop.send(());
        last.await;
        // A program that doesn't read its answer mustn't keep this one from ending.
        let _ = timeout(STOP_WITHIN, answering).await;
    }
}

fn listen(folder: &Path, path: &Path) -> Result<UnixListener, StartError> {
    let at = |source| StartError::Control {
        path: path.into(),
        source,
    };
    if fs::metadata(folder).map_err(at)?.permissions().mode() & 0o077 != 0 {
        return Err(StartError::FolderShared(folder.into()));
    }
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(at(error)),
        _ => {}
    }
    let listener = UnixListener::bind(path).map_err(at)?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(at)?;
    Ok(listener)
}

async fn status(State(running): State<Running>) -> Json<Status> {
    Json(running.service.status())
}

/// Answers with the code at once, and with what became of it when that is known. Whoever asked and went away shows it to
/// nobody any more, so it ends with the answer.
async fn create_code(State(running): State<Running>) -> Response {
    struct Shown(PairingCode);
    impl Drop for Shown {
        fn drop(&mut self) {
            self.0.cancel();
        }
    }

    let code = Shown(running.link.create_code(LIFETIME).await);
    let offer = Offer {
        text: code.0.text().into(),
        local_only: code.0.local_only(),
    };
    let lines = stream::unfold((Some(offer), Some(code)), |(offer, code)| async {
        let code = code?;
        match offer {
            Some(offer) => Some((line(&offer), (None, Some(code)))),
            None => Some((line(&code.0.paired().await), (None, None))),
        }
    });
    Body::from_stream(lines).into_response()
}

fn line(value: &impl serde::Serialize) -> Result<String, Infallible> {
    let json = serde_json::to_string(value).expect("plain data");
    Ok(json + "\n")
}

async fn devices(State(running): State<Running>) -> Json<Vec<KnownDevice>> {
    let devices = running
        .link
        .devices()
        .into_iter()
        .map(|device| KnownDevice {
            online: matches!(
                running.link.presence(device.id),
                Some(DevicePresence::Online { .. })
            ),
            device,
        });
    Json(devices.collect())
}

async fn rename(
    State(running): State<Running>,
    extract::Path(id): extract::Path<EndpointId>,
    Json(Renaming { name }): Json<Renaming>,
) -> Response {
    answer(running.link.rename(id, &name).await)
}

async fn revoke(
    State(running): State<Running>,
    extract::Path(id): extract::Path<EndpointId>,
) -> Response {
    answer(running.link.revoke(id).await.map(drop))
}

fn answer(changed: Result<(), ChangeError>) -> Response {
    let Err(error) = changed else {
        return Json(Value::Null).into_response();
    };
    let status = match error {
        ChangeError::UnknownDevice(_) => StatusCode::NOT_FOUND,
        ChangeError::InvalidName => StatusCode::BAD_REQUEST,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    let message = error.to_string();
    (status, Json(Refusal { message })).into_response()
}
