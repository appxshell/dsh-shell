//! What an app can have of dsh: the DSH protocol's methods, which our plugin in dsh answers, and how things stand. What
//! passes through is proto JSON, untouched; only the versions at the start of a [`sync`] are read here.

mod status;

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use dsh_protocol::{A2A_VERSION, DSH_VERSION, dsh::Versions};
use serde_json::{Value, json};
use thiserror::Error;
use tokio::{
    sync::{mpsc, oneshot, watch},
    task::JoinHandle,
    time::{Instant, sleep},
};

use crate::{
    HostConfig,
    dsh::{self, Dsh, DshError, DshEvent, DshSource, Held, Note, Subscription},
    setup::{self, Programs, SetupError},
};
pub use status::Status;

/// The plugin's namespace among dsh's Remote methods.
const PLUGIN: &str = "dshShell";
/// What an app may call. Nothing else of dsh, or of the plugin, can be reached from outside this computer.
const METHODS: [&str; 27] = [
    "AddMcpServer",
    "AddMember",
    "CancelTask",
    "CreateSchedule",
    "CreateSpace",
    "DeleteMemory",
    "DeleteSchedule",
    "EditMemory",
    "GetSpaceContents",
    "GetTask",
    "ListDeliverables",
    "ListMemory",
    "ListSchedules",
    "ListSpaceActivity",
    "ListSpaceTimeline",
    "ListSpaces",
    "ListTasks",
    "OpenFile",
    "RemoveMcpServer",
    "RemoveMember",
    "RemoveSkill",
    "RenderPreview",
    "RunSchedule",
    "SaveSkill",
    "SendMessage",
    "UpdateSchedule",
    "UpdateSpace",
];
/// The plugin's own refusals, by A2A's names for them or ours. Any other is one of dsh's, which apps don't know.
const REFUSALS: [&str; 11] = [
    "ContentTypeNotSupportedError",
    "InvalidParamsError",
    "TaskNotCancelableError",
    "TaskNotFoundError",
    "UnsupportedOperationError",
    "dshFolderNotAllowedError",
    "dshNoFileError",
    "dshNoFolderError",
    "dshNoPreviewError",
    "dshNotWaitingError",
    "dshServerFailedError",
];

const FIRST_RETRY: Duration = Duration::from_secs(1);
const LONGEST_RETRY: Duration = Duration::from_secs(30);
/// How often to look whether the person has installed what is missing, or given dsh what it lacks.
const LOOK_AGAIN: Duration = Duration::from_secs(5);
/// How long a dsh may take to start our plugin once it is ready itself, before the plugin counts as missing.
const PLUGIN_READY_WITHIN: Duration = Duration::from_secs(2);
const PLUGIN_ASK_AGAIN: Duration = Duration::from_millis(50);
/// How long a dsh of the person's may take to load a plugin that was added. It took half of that (dsh 0.4.1-alpha.2).
const TAKEN_UP_WITHIN: Duration = Duration::from_secs(5);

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
    #[error("programs to run and folders are named on the host's own computer alone")]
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
///
/// dsh says where it is as soon as it is ready itself, which can be a moment before our plugin is.
pub async fn sync(dsh: &Dsh) -> Result<Subscription, CallError> {
    let giving_up = Instant::now() + PLUGIN_READY_WITHIN;
    loop {
        match open_sync(dsh).await {
            Err(CallError::NoPlugin) if Instant::now() < giving_up => sleep(PLUGIN_ASK_AGAIN).await,
            opened => return opened,
        }
    }
}

async fn open_sync(dsh: &Dsh) -> Result<Subscription, CallError> {
    let mut frames = dsh.subscribe(&format!("{PLUGIN}/Sync"), json!({}))?;
    let mut first = frames.next().await.ok_or(DshError::Disconnected)??;
    let versions: Versions = serde_json::from_value(first["versions"].take())
        .map_err(|error| DshError::Protocol(format!("Sync didn't start with versions: {error}")))?;
    if (versions.dsh.as_str(), versions.a2a.as_str()) != (DSH_VERSION, A2A_VERSION) {
        return Err(CallError::OtherVersion(versions));
    }
    Ok(frames)
}

/// What the person wants done with dsh, answered once the [`Status`] tells how things stand after it.
enum Ask {
    AddPlugin(Adding),
    LookAgain(oneshot::Sender<()>),
}

/// The same for as long as a host runs, whether dsh is there or not.
pub(crate) struct Service {
    /// `None` until dsh has been reached once. From then on the [`Dsh`] itself keeps the connection.
    dsh: watch::Receiver<Option<Arc<Dsh>>>,
    status: watch::Receiver<Status>,
    asks: mpsc::Sender<Ask>,
    /// Where a new model key is tried.
    deepseek: String,
    /// The task that keeps the first two, and what ends it. `None` once it was stopped.
    keeper: Mutex<Option<(oneshot::Sender<()>, JoinHandle<()>)>>,
}

impl Service {
    /// Connects to the dsh that runs with our plugin in it, or starts one, and goes on trying.
    pub(crate) fn start(config: HostConfig) -> Self {
        let (current, dsh) = watch::channel(None);
        let (told, status) = watch::channel(Status::Starting);
        let (asks, asked) = mpsc::channel(1);
        let deepseek = config.deepseek.clone();
        let (stop, stopped) = oneshot::channel();
        let keeper = tokio::spawn(async move {
            tokio::select! {
                () = keep(&config, &current, &told, asked) => {}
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
            asks,
            deepseek,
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

    /// Adds our plugin to dsh, or replaces the one that is there. dsh is started again for it, unless it is the person's own.
    pub(crate) async fn add_plugin(&self) -> Result<(), SetupError> {
        self.ask(Ask::AddPlugin).await?
    }

    /// Gives dsh a model key that DeepSeek takes.
    pub(crate) async fn keep_key(&self, key: &str) -> Result<(), SetupError> {
        setup::keep_key(&*self.dsh()?, &self.deepseek, key).await?;
        self.ask(Ask::LookAgain).await?;
        Ok(())
    }

    async fn ask<T>(&self, ask: impl FnOnce(oneshot::Sender<T>) -> Ask) -> Result<T, DshError> {
        let (answer, answered) = oneshot::channel();
        // It fails only once the host has been stopped.
        let asked = self.asks.send(ask(answer)).await;
        asked.map_err(|_| DshError::Disconnected)?;
        answered.await.map_err(|_| DshError::Disconnected)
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

/// Who waits to hear what became of the plugin.
type Adding = oneshot::Sender<Result<(), SetupError>>;

/// Gets to dsh, and says how things stand from then on. It ends only when the connection does, for good.
async fn keep(
    config: &HostConfig,
    current: &watch::Sender<Option<Arc<Dsh>>>,
    told: &watch::Sender<Status>,
    mut asked: mpsc::Receiver<Ask>,
) {
    let mut wait = FIRST_RETRY;
    let mut added = None;
    loop {
        let programs = Programs::find(config).await;
        let opened = open(config, &programs).await;
        let status = match &opened {
            Ok((dsh, _)) => status::look(dsh, &programs).await,
            Err(error) => status::without_dsh(error, &programs).await,
        };
        let lacking = status.can_be_helped();
        tell(told, status);
        // Whoever asked may have gone.
        if let Some((adding, result)) = added.take() {
            let adding: Adding = adding;
            let _ = adding.send(result);
        }

        let adding = match opened {
            Ok((dsh, events)) => {
                wait = FIRST_RETRY;
                let dsh = Arc::new(dsh);
                current.send_replace(Some(Arc::clone(&dsh)));
                let Some(adding) = follow(&dsh, events, &programs, told, &mut asked).await else {
                    return;
                };
                // The plugin takes a new start. By then a dsh of the person's has taken it up, and is the one to connect to.
                current.send_replace(None);
                dsh.stop().await;
                Some(adding)
            }
            Err(_) => {
                let again = if lacking { LOOK_AGAIN } else { wait };
                wait = LONGEST_RETRY.min(wait * 2);
                tokio::select! {
                    Some(ask) = asked.recv() => match ask {
                        Ask::AddPlugin(adding) => Some(adding),
                        Ask::LookAgain(_) => None,
                    },
                    () = sleep(again) => None,
                }
            }
        };
        if let Some(adding) = adding {
            let result = setup::add_plugin(&programs, &config.dsh_folder).await;
            if result.is_ok() {
                dsh::wait_for(&config.dsh_folder, TAKEN_UP_WITHIN).await;
            }
            added = Some((adding, result));
        }
    }
}

/// Says how things stand with a dsh that was reached, until it is to have the plugin; `None` when the connection has ended.
async fn follow(
    dsh: &Dsh,
    mut events: mpsc::Receiver<DshEvent>,
    programs: &Programs,
    told: &watch::Sender<Status>,
    asked: &mut mpsc::Receiver<Ask>,
) -> Option<Adding> {
    loop {
        let lacking = told.borrow().can_be_helped();
        tokio::select! {
            event = events.recv() => match event? {
                DshEvent::Offline(error) => tell(told, error.into()),
                DshEvent::Online => tell(told, status::look(dsh, programs).await),
                // The plugin tells the apps of what waits for a person.
                DshEvent::Announced { .. } | DshEvent::Asked(_) | DshEvent::Withdrawn { .. } => {}
            },
            Some(ask) = asked.recv() => match ask {
                Ask::AddPlugin(adding) => return Some(adding),
                Ask::LookAgain(looked) => {
                    tell(told, status::look(dsh, programs).await);
                    let _ = looked.send(());
                }
            },
            () = sleep(LOOK_AGAIN), if lacking => tell(told, status::look(dsh, programs).await),
        }
    }
}

async fn open(
    config: &HostConfig,
    programs: &Programs,
) -> Result<(Dsh, mpsc::Receiver<DshEvent>), DshError> {
    let HostConfig {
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
        setup::refresh_plugin(folder).await;
    }

    let mut held = Held::new(programs.dsh()).with_note(note);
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
