//! The host in the desktop app's own process: `dsh-host`, for TSX. It decides nothing, and `app/connection/here.ts` is
//! the only one that imports it. Phones have none of it: `app/nsh.json` links it for desktops alone.
//!
//! JSON goes through as text, since TSX and the library each read it their own way.

mod code;
mod failure;
mod status;
mod sync;

use std::{sync::Arc, time::Duration};

use dsh_host::{Changes, Host as Library, HostConfig};
use nsh_core::prelude::*;
use tokio::{sync::Mutex, time::sleep};

pub use code::PairingCode;
use failure::{no_home, not_running, refused, setup_failed, start_failed};
pub use status::Status;
pub use sync::SyncStream;

/// The one host of this process. It outlives the TSX that started it, which is loaded anew on a hot update.
static RUNNING: Mutex<Option<Arc<Library>>> = Mutex::const_new(None);

/// How long a pairing code lets a device in: time to fetch the phone, and little for anyone else who sees it.
const LIFETIME: Duration = Duration::from_secs(5 * 60);

/// The host on this computer.
#[module]
pub struct Host;

#[module]
impl Host {
    /// Connects to dsh, or starts it, and lets paired devices in. It doesn't wait for dsh: `status` tells. When it is
    /// running already, that one goes on. Fails with `ERR_HOST_ALREADY_RUNNING` while another program is the host.
    pub async fn start() -> Result<(), JsError> {
        let host = off_engine(async {
            let mut running = RUNNING.lock().await;
            if let Some(host) = &*running {
                return Ok::<_, JsError>(Arc::clone(host));
            }
            let mut config = HostConfig::usual().ok_or_else(no_home)?;
            config.dsh_log = Some(config.state_folder.join("dsh.log"));
            let host = Arc::new(Library::start(config).await.map_err(start_failed)?);
            *running = Some(Arc::clone(&host));
            Ok(host)
        })
        .await?;
        keep_showing(&host);
        Ok(())
    }

    /// Says goodbye to the devices, stops the dsh that it started, and resolves once both are done.
    pub async fn stop() {
        off_engine(async {
            let mut running = RUNNING.lock().await;
            let Some(mut host) = running.take() else {
                return;
            };
            host.stop().await;
            // The state folder is free once the last call that uses it has ended, and none lasts now.
            while let Err(used) = Arc::try_unwrap(host) {
                host = used;
                sleep(Duration::from_millis(10)).await;
            }
        })
        .await;
    }

    /// What stands between the person and their work, as an accessor that follows every change.
    pub fn status(_cx: &mut ModuleCx) -> Signal<Status> {
        global()
    }

    /// Calls a method of the DSH protocol. The request and the answer are proto JSON. A refusal has the protocol's name
    /// for it as its `code`.
    pub async fn call(method: String, request: String) -> Result<String, JsError> {
        let request = serde_json::from_str(&request)
            .map_err(|error| JsError::Type(format!("request: {error}")))?;
        off_engine(async move {
            let answer = running().await?.call(&method, request).await;
            answer.map(|json| json.to_string()).map_err(refused)
        })
        .await
    }

    /// Opens the protocol's `Sync`.
    pub async fn sync() -> Result<SyncStream, JsError> {
        let frames = off_engine(async { running().await?.sync().await.map_err(refused) }).await?;
        Ok(SyncStream::new(frames))
    }

    /// Makes a code that lets one device pair, within five minutes.
    pub async fn create_code() -> Result<PairingCode, JsError> {
        let code = off_engine(async {
            let host = running().await?;
            Ok::<_, JsError>(host.create_code(LIFETIME).await)
        })
        .await?;
        Ok(PairingCode::new(code))
    }

    /// Adds our plugin to dsh, or replaces the one that is there, and resolves once `status` tells how things stand with it.
    /// It changes dsh's configuration, so the person has to have agreed. Fails with `ERR_SETUP_PLUGIN` when dsh doesn't take
    /// it. A dsh that the person started themselves keeps another version until they start it again.
    pub async fn add_plugin() -> Result<(), JsError> {
        off_engine(async { running().await?.add_plugin().await.map_err(setup_failed) }).await
    }

    /// Tries a model key, and gives it to dsh, which alone keeps it. Fails with `ERR_SETUP_KEY_REFUSED` when DeepSeek
    /// doesn't take it, and with `ERR_SETUP_KEY_NOT_TRIED` when DeepSeek can't be reached; neither is kept.
    pub async fn keep_key(key: String) -> Result<(), JsError> {
        off_engine(async move { running().await?.keep_key(&key).await.map_err(setup_failed) }).await
    }

    /// Asks the program that is the host on this computer, when it isn't this app, for a code to pair this app with.
    pub async fn code_of_running() -> Result<String, JsError> {
        off_engine(code::of_running()).await
    }
}

async fn running() -> Result<Arc<Library>, JsError> {
    RUNNING.lock().await.clone().ok_or_else(not_running)
}

/// Brings the accessor up to date now and on every change, for as long as this host is there.
fn keep_showing(host: &Arc<Library>) {
    let mut changes: Changes = host.changes();
    // Held on to, the host couldn't stop.
    let host = Arc::downgrade(host);
    let show = move || {
        let Some(host) = host.upgrade() else {
            return false;
        };
        global().set(Status::from(host.status()));
        true
    };
    show();
    // Not the caller's to end: a component may have started the host.
    Owner::detached().run(|| {
        spawn(async move { while changes.next().await && show() {} });
    });
}

/// Runs the library's work on the runtime's threads, so that no frame waits for it. The work goes on when nobody waits for
/// it any more.
async fn off_engine<T: Send + 'static>(work: impl Future<Output = T> + Send + 'static) -> T {
    match background(work).await {
        Ok(result) => result,
        Err(error) => match error.try_into_panic() {
            Ok(panic) => std::panic::resume_unwind(panic),
            // The runtime is shutting down, and drops this future too.
            Err(_) => std::future::pending().await,
        },
    }
}

/// What TSX can import.
#[native_module("dsh-host-nsh/native")]
fn native(registry: &mut Registry) {
    registry
        .module::<Host>()
        .class::<PairingCode>()
        .class::<SyncStream>();
}
