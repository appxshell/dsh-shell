//! What an app can have of dsh: the DSH protocol's methods, which our plugin in dsh answers, and how things stand. What
//! passes through is proto JSON, untouched; only the versions at the start of a [`sync`] are read here.

#[cfg(unix)]
mod search_path;
mod status;

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use dsh_protocol::{A2A_VERSION, DSH_VERSION, dsh::Versions};
use serde_json::{Value, json};
use thiserror::Error;
use tokio::{
    process::Command,
    sync::{mpsc, oneshot, watch},
    task::JoinHandle,
    time::sleep,
};

use crate::{
    HostConfig,
    dsh::{Dsh, DshError, DshEvent, DshSource, Held, Note, Subscription},
};
pub use status::Status;

/// The plugin's namespace among dsh's Remote methods.
const PLUGIN: &str = "dshShell";
/// What an app may call. Nothing else of dsh, or of the plugin, can be reached from outside this computer.
const METHODS: [&str; 13] = [
    "AddMcpServer",
    "GetSpaceContents",
    "GetTask",
    "ListDeliverables",
    "ListSpaceTimeline",
    "ListSpaces",
    "ListTasks",
    "OpenFile",
    "RemoveMcpServer",
    "RemoveSkill",
    "RenderPreview",
    "SaveSkill",
    "SendMessage",
];
/// The plugin's own refusals, by A2A's names for them or ours. Any other is one of dsh's, which apps don't know.
const REFUSALS: [&str; 8] = [
    "ContentTypeNotSupportedError",
    "InvalidParamsError",
    "TaskNotFoundError",
    "UnsupportedOperationError",
    "dshNoFileError",
    "dshNoPreviewError",
    "dshNotWaitingError",
    "dshServerFailedError",
];

const FIRST_RETRY: Duration = Duration::from_secs(1);
const LONGEST_RETRY: Duration = Duration::from_secs(30);
/// How often to look whether the person has given a running dsh what it lacks, which dsh doesn't tell.
const LOOK_AGAIN: Duration = Duration::from_secs(5);

#[derive(Debug, Error)]
pub enum CallError {
    #[error("the DSH protocol has no method `{0}`")]
    UnknownMethod(String),
    #[error("dsh runs without the DSH Shell plugin")]
    NoPlugin,
    #[error(
        "the DSH Shell plugin in dsh speaks the DSH protocol {} with A2A {}, and this host {DSH_VERSION} with {A2A_VERSION}",
        .0.dsh, .0.a2a
    )]
    OtherVersion(Versions),
    #[error("which programs run on the host's computer is settled there alone")]
    OnlyHere,
    /// The plugin's, in its own words.
    #[error("{message}")]
    Refused { name: &'static str, message: String },
    #[error(transparent)]
    Dsh(DshError),
}

impl CallError {
    /// What apps know it by, over link and in the app itself: `docs/reference/protocol.md` lists them.
    pub fn name(&self) -> &'static str {
        match self {
            Self::UnknownMethod(_) => "MethodNotFoundError",
            Self::NoPlugin => "dshNoPluginError",
            Self::OtherVersion(_) => "dshOtherVersionError",
            Self::OnlyHere => "dshOnlyHereError",
            Self::Refused { name, .. } => name,
            Self::Dsh(DshError::Refused { .. } | DshError::Protocol(_)) => "InternalError",
            Self::Dsh(_) => "dshOfflineError",
        }
    }
}

impl From<DshError> for CallError {
    fn from(error: DshError) -> Self {
        let DshError::Refused { code, message } = error else {
            return Self::Dsh(error);
        };
        if code == "gateway/invocation-unavailable" {
            return Self::NoPlugin;
        }
        match REFUSALS.into_iter().find(|name| *name == code) {
            Some(name) => Self::Refused { name, message },
            None => Self::Dsh(DshError::Refused { code, message }),
        }
    }
}

/// What an app reads first of `Sync`, before what [`sync`] gives. The plugin's versions are ours too.
pub fn versions() -> Value {
    json!({ "versions": { "dsh": DSH_VERSION, "a2a": A2A_VERSION } })
}

/// Calls a method of the DSH protocol. The request and the answer are proto JSON.
pub async fn call(dsh: &Dsh, method: &str, request: Value) -> Result<Value, CallError> {
    if !METHODS.contains(&method) {
        return Err(CallError::UnknownMethod(method.into()));
    }
    let answer = dsh
        .call(&format!("{PLUGIN}/{method}"), json!({ "request": request }))
        .await?;
    Ok(answer)
}

/// Opens the protocol's `Sync` stream, once the plugin has said that it speaks the same versions. Every item is a
/// `SyncFrame` as proto JSON. Whoever opens it reads the lists after that, and has missed nothing.
pub async fn sync(dsh: &Dsh) -> Result<Subscription, CallError> {
    let mut frames = dsh.subscribe(&format!("{PLUGIN}/Sync"), json!({}))?;
    let mut first = frames.next().await.ok_or(DshError::Disconnected)??;
    let versions: Versions = serde_json::from_value(first["versions"].take())
        .map_err(|error| DshError::Protocol(format!("Sync didn't start with versions: {error}")))?;
    if (versions.dsh.as_str(), versions.a2a.as_str()) != (DSH_VERSION, A2A_VERSION) {
        return Err(CallError::OtherVersion(versions));
    }
    Ok(frames)
}

/// The same for as long as a host runs, whether dsh is there or not.
pub(crate) struct Service {
    /// `None` until dsh has been reached once. From then on the [`Dsh`] itself keeps the connection.
    dsh: watch::Receiver<Option<Arc<Dsh>>>,
    status: watch::Receiver<Status>,
    /// The task that keeps the two, and what ends it. `None` once it was stopped.
    keeper: Mutex<Option<(oneshot::Sender<()>, JoinHandle<()>)>>,
}

impl Service {
    /// Connects to the dsh that runs with our plugin in it, or starts one, and goes on trying.
    pub(crate) fn start(config: HostConfig) -> Self {
        let (current, dsh) = watch::channel(None);
        let (told, status) = watch::channel(Status::Starting);
        let (stop, stopped) = oneshot::channel();
        let keeper = tokio::spawn(async move {
            tokio::select! {
                () = keep(&config, &current, &told) => {}
                // Also when the `Service` is dropped.
                _ = stopped => {}
            }
            let dsh = current.send_replace(None);
            if let Some(dsh) = dsh {
                dsh.stop().await;
            }
        });
        Self {
            dsh,
            status,
            keeper: Mutex::new(Some((stop, keeper))),
        }
    }

    pub(crate) fn status(&self) -> Status {
        self.status.borrow().clone()
    }

    pub(crate) fn watch(&self) -> watch::Receiver<Status> {
        self.status.clone()
    }

    pub(crate) async fn call(&self, method: &str, request: Value) -> Result<Value, CallError> {
        call(&*self.dsh()?, method, request).await
    }

    pub(crate) async fn sync(&self) -> Result<Subscription, CallError> {
        sync(&*self.dsh()?).await
    }

    /// Lets go of dsh, and stops it if a host started it.
    pub(crate) async fn stop(&self) {
        let keeper = self.keeper.lock().expect("nothing panics with it").take();
        let Some((stop, keeper)) = keeper else {
            return;
        };
        let _ = stop.send(());
        if let Err(error) = keeper.await {
            std::panic::resume_unwind(error.into_panic());
        }
    }

    fn dsh(&self) -> Result<Arc<Dsh>, DshError> {
        self.dsh.borrow().clone().ok_or(DshError::Disconnected)
    }
}

/// Gets to dsh, and says how things stand from then on. It ends only when the connection does, for good.
async fn keep(
    config: &HostConfig,
    current: &watch::Sender<Option<Arc<Dsh>>>,
    told: &watch::Sender<Status>,
) {
    let mut wait = FIRST_RETRY;
    let (dsh, mut events) = loop {
        match open(config).await {
            Ok(opened) => break opened,
            Err(error) => tell(told, error.into()),
        }
        sleep(wait).await;
        wait = LONGEST_RETRY.min(wait * 2);
    };
    let dsh = Arc::new(dsh);
    current.send_replace(Some(Arc::clone(&dsh)));
    tell(told, status::look(&dsh).await);

    loop {
        let lacking = told.borrow().can_be_helped();
        tokio::select! {
            event = events.recv() => match event {
                Some(DshEvent::Offline(error)) => tell(told, error.into()),
                Some(DshEvent::Online) => tell(told, status::look(&dsh).await),
                // The plugin tells the apps of what waits for a person.
                Some(DshEvent::Announced { .. } | DshEvent::Asked(_) | DshEvent::Withdrawn { .. }) => {}
                None => return,
            },
            () = sleep(LOOK_AGAIN), if lacking => tell(told, status::look(&dsh).await),
        }
    }
}

async fn open(config: &HostConfig) -> Result<(Dsh, mpsc::Receiver<DshEvent>), DshError> {
    let HostConfig {
        dsh: program,
        dsh_folder: folder,
        dsh_log: log,
        state_folder,
        ..
    } = config;
    let note = Note::new(state_folder, folder);
    // The dsh of a host that was killed is there to hold, and no other to connect to.
    if !note.is_current().await {
        match Dsh::open(DshSource::Connect(folder.clone())).await {
            Err(DshError::NotRunning) => {}
            opened => return opened,
        }
    }

    let mut dsh = Command::new(program);
    dsh.env("DSH_HOME", folder);
    #[cfg(unix)]
    if let Some(path) = search_path::beyond_ours(program).await {
        dsh.env("PATH", path);
    }
    let mut held = Held::new(dsh).with_note(note);
    if let Some(log) = log {
        held = held.with_log(log.clone());
    }
    Dsh::open(held.into()).await
}

fn tell(told: &watch::Sender<Status>, status: Status) {
    told.send_if_modified(|before| {
        let changed = *before != status;
        *before = status;
        changed
    });
}
