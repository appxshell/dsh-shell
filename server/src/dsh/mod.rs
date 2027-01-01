//! The connection to the user's dsh: the only place in DSH Shell that talks to it.
//!
//! [`Dsh`] holds a dsh web (starts it, and starts it again when it dies) or connects to one that is already running,
//! which our plugin inside it makes possible; it signs in, and keeps the connection up. Through it the server calls
//! dsh's Remote methods, subscribes to their streams, and gets what dsh announces and asks as [`DshEvent`]s.
//!
//! What passes through is dsh's own JSON, or our plugin's, untouched: the server carries it and doesn't read it.

mod address;
mod error;
mod process;
mod running;
mod streams;

use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use reqwest::{
    Client, StatusCode, Url,
    header::{CONTENT_TYPE, COOKIE, HeaderValue},
    redirect::Policy,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::{
    process::Command,
    sync::{mpsc, oneshot, watch},
    task::JoinHandle,
    time::{sleep, timeout},
};

pub use error::DshError;
use process::DshProcess;
pub use running::dsh_folder;
pub use streams::Subscription;
use streams::{Refusal, Streams};

/// Events waiting for the server to read them.
const EVENTS: usize = 256;
const FIRST_RETRY: Duration = Duration::from_millis(500);
const LONGEST_RETRY: Duration = Duration::from_secs(30);
/// The event stream tells it is ready as soon as it opens.
const READY_WITHIN: Duration = Duration::from_secs(15);

/// Where dsh comes from.
pub enum DshSource {
    /// A dsh to start and to stop: the program, with any arguments and environment of its own.
    Hold(Command),
    /// The dsh web that is already running on this folder, with our plugin in it. When it is stopped and started again,
    /// the connection follows.
    Connect(PathBuf),
}

/// What dsh tells the server.
#[derive(Debug)]
pub enum DshEvent {
    /// The connection is back after [`DshEvent::Offline`]. Subscriptions must be opened again; requests that are still
    /// open are told again; announcements made in between are lost.
    Online,
    /// The connection was lost, or couldn't be got back yet, and why. The server keeps trying.
    Offline(DshError),
    /// Something happened in dsh.
    Announced { name: String, args: Value },
    /// Something in dsh waits for a person.
    Asked(DshRequest),
    /// A request that no longer waits: someone answered it elsewhere, or its work was stopped.
    Withdrawn { id: String },
}

/// A question or an approval that a session waits on. Every client of dsh gets it, and the first answer counts.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct DshRequest {
    #[serde(rename = "eventId")]
    pub id: String,
    /// The session that waits.
    #[serde(rename = "agentId")]
    pub session: String,
    /// `approval/request` or `user-questions/request`.
    #[serde(rename = "event")]
    pub name: String,
    #[serde(rename = "request")]
    pub body: Value,
}

/// An item of dsh's own event stream.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum HostEvent {
    Ready {
        #[serde(rename = "clientId")]
        client: String,
    },
    Emit {
        event: String,
        args: Value,
    },
    Waterfall(DshRequest),
    Cancel {
        #[serde(rename = "eventId")]
        id: String,
    },
}

/// One signed-in connection. The next one has another client id, and another cookie when dsh is held or was restarted.
struct Connection {
    http: Client,
    origin: Url,
    cookie: HeaderValue,
    streams: Streams,
    /// How dsh knows this connection when it answers a request.
    client: String,
}

/// The connection to dsh.
pub struct Dsh {
    connection: watch::Receiver<Option<Arc<Connection>>>,
    last_id: AtomicU64,
    /// The task that keeps the connection, and what ends it. `None` once it was stopped.
    keeper: Mutex<Option<(oneshot::Sender<()>, JoinHandle<()>)>>,
}

impl Dsh {
    /// Starts dsh or connects to it, and returns once it answers. The events have to be read: while they aren't, dsh's
    /// announcements wait, and when too many do the connection starts over.
    pub async fn open(source: DshSource) -> Result<(Self, mpsc::Receiver<DshEvent>), DshError> {
        let http = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .tls_backend_preconfigured(no_tls())
            .build()?;
        let source = match source {
            DshSource::Hold(command) => DshSource::Hold(process::serve_locally(command)),
            connect @ DshSource::Connect(_) => connect,
        };
        let mut keeper = Keeper {
            http,
            source,
            process: None,
        };
        let (connection, host_events) = keeper.connect().await?;

        let (current, watched) = watch::channel(Some(Arc::new(connection)));
        let (events, received) = mpsc::channel(EVENTS);
        let (stop, stopped) = oneshot::channel();
        let keeper = tokio::spawn(async move {
            tokio::select! {
                () = keeper.keep(host_events, &current, &events) => {}
                // Also when the `Dsh` is dropped.
                _ = stopped => {}
            }
            current.send_replace(None);
            if let Some(process) = keeper.process.take() {
                process.stop().await;
            }
        });
        let dsh = Self {
            connection: watched,
            last_id: AtomicU64::new(0),
            keeper: Mutex::new(Some((stop, keeper))),
        };
        Ok((dsh, received))
    }

    /// Calls a Remote method, `<namespace>/<method>`, with its named arguments. It waits as long as dsh takes.
    pub async fn call(&self, method: &str, args: Value) -> Result<Value, DshError> {
        self.connection()?.call(self.next_id(), method, args).await
    }

    /// Opens a Remote method that streams.
    pub fn subscribe(&self, method: &str, args: Value) -> Result<Subscription, DshError> {
        self.connection()?
            .streams
            .open(self.next_id(), method, args)
    }

    /// Answers a request by its id. dsh ignores the answer when the request no longer waits.
    pub async fn answer(&self, request: &str, answer: Value) -> Result<(), DshError> {
        let connection = self.connection()?;
        let args = json!({
            "clientId": connection.client,
            "eventId": request,
            "outcome": { "kind": "result", "value": answer },
        });
        connection
            .call(self.next_id(), "$events/result", args)
            .await?;
        Ok(())
    }

    /// Closes the connection, and stops dsh if this server started it.
    pub async fn stop(&self) {
        let keeper = self.keeper.lock().expect("nothing panics with it").take();
        let Some((stop, keeper)) = keeper else {
            return;
        };
        let _ = stop.send(());
        if let Err(error) = keeper.await {
            std::panic::resume_unwind(error.into_panic());
        }
    }

    fn connection(&self) -> Result<Arc<Connection>, DshError> {
        self.connection
            .borrow()
            .clone()
            .ok_or(DshError::Disconnected)
    }

    fn next_id(&self) -> u64 {
        self.last_id.fetch_add(1, Ordering::Relaxed) + 1
    }
}

/// dsh answers in plain HTTP on this computer, so no certificate is good. reqwest has to be told, since link's own use of
/// it turns TLS on for everyone, without the cryptography that it then asks for.
#[expect(
    deprecated,
    reason = "what ring lacks is for connections over TLS, and this makes none"
)]
fn no_tls() -> rustls::ClientConfig {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("ring has the default versions")
        .with_root_certificates(rustls::RootCertStore::empty())
        .with_no_client_auth()
}

impl Connection {
    async fn call(&self, id: u64, method: &str, args: Value) -> Result<Value, DshError> {
        #[derive(Deserialize)]
        struct Response {
            result: Outcome,
        }
        #[derive(Deserialize)]
        struct Outcome {
            #[serde(default)]
            value: Value,
            error: Option<Refusal>,
        }

        let url = self
            .origin
            .join(&format!("api/{method}"))
            .map_err(|_| DshError::Protocol(format!("`{method}` isn't a method name")))?;
        let response = self
            .http
            .post(url)
            .header(COOKIE, &self.cookie)
            .json(&json!({
                "type": "client-request", "rpcId": id.to_string(), "method": method, "payload": { "args": args },
            }))
            .send()
            .await?;
        match response.status() {
            StatusCode::OK => {}
            // The cookie ended with its socket, or with the dsh that took it.
            StatusCode::UNAUTHORIZED => return Err(DshError::Disconnected),
            status => return Err(DshError::Protocol(format!("{method} answered {status}"))),
        }
        // Results that hold bytes come as multipart; nothing here asks for one yet.
        let json = response
            .headers()
            .get(CONTENT_TYPE)
            .is_some_and(|kind| kind.as_bytes().starts_with(b"application/json"));
        if !json {
            return Err(DshError::Protocol(format!(
                "{method} didn't answer in JSON"
            )));
        }
        let Outcome { value, error } = response.json::<Response>().await?.result;
        error.map_or(Ok(value), |refusal| Err(refusal.into()))
    }
}

/// Keeps dsh running and connected.
struct Keeper {
    http: Client,
    source: DshSource,
    /// The dsh this server started, if it holds one.
    process: Option<DshProcess>,
}

impl Keeper {
    /// Starts dsh when it has to run and doesn't, signs in and opens dsh's event stream.
    async fn connect(&mut self) -> Result<(Connection, Subscription), DshError> {
        let (origin, cookie) = match &mut self.source {
            DshSource::Connect(folder) => running::find(&self.http, folder).await?,
            DshSource::Hold(command) => {
                if !self.process.as_mut().is_some_and(DshProcess::is_running) {
                    self.process = Some(DshProcess::start(command).await?);
                }
                let address = self.process.as_ref().expect("it runs").address();
                let cookie = address.sign_in(&self.http).await?;
                (address.origin().clone(), cookie)
            }
        };
        let streams = Streams::connect(&origin, &cookie).await?;

        let mut events = streams.open(0, "$events", json!({}))?;
        let first = timeout(READY_WITHIN, events.next())
            .await
            .map_err(|_| DshError::Protocol("the event stream didn't open".into()))?
            .ok_or(DshError::Disconnected)??;
        let Ok(HostEvent::Ready { client }) = serde_json::from_value(first) else {
            return Err(DshError::Protocol(
                "the event stream didn't start with ready".into(),
            ));
        };
        let connection = Connection {
            http: self.http.clone(),
            origin,
            cookie,
            streams,
            client,
        };
        Ok((connection, events))
    }

    /// Passes dsh's events on and reconnects whenever the connection is lost, until nobody reads the events any more.
    async fn keep(
        &mut self,
        mut host_events: Subscription,
        current: &watch::Sender<Option<Arc<Connection>>>,
        events: &mpsc::Sender<DshEvent>,
    ) {
        loop {
            let mut reason = match pass_on(&mut host_events, events).await {
                Some(reason) => reason,
                None => return,
            };
            current.send_replace(None);

            let mut wait = FIRST_RETRY;
            let connection = loop {
                if events.send(DshEvent::Offline(reason)).await.is_err() {
                    return;
                }
                sleep(wait).await;
                wait = LONGEST_RETRY.min(wait * 2);
                match self.connect().await {
                    Ok((connection, reopened)) => {
                        host_events = reopened;
                        break connection;
                    }
                    Err(error) => reason = error,
                }
            };
            current.send_replace(Some(Arc::new(connection)));
            if events.send(DshEvent::Online).await.is_err() {
                return;
            }
        }
    }
}

/// Passes dsh's events on until the connection is lost, and returns why; `None` when nobody reads them any more.
async fn pass_on(
    host_events: &mut Subscription,
    events: &mpsc::Sender<DshEvent>,
) -> Option<DshError> {
    loop {
        let item = match host_events.next().await {
            Some(Ok(item)) => item,
            Some(Err(error)) => return Some(error),
            None => return Some(DshError::Disconnected),
        };
        let event = match serde_json::from_value(item) {
            Ok(HostEvent::Emit { event, args }) => DshEvent::Announced { name: event, args },
            Ok(HostEvent::Waterfall(request)) => DshEvent::Asked(request),
            Ok(HostEvent::Cancel { id }) => DshEvent::Withdrawn { id },
            Ok(HostEvent::Ready { .. }) => continue,
            Err(error) => {
                return Some(DshError::Protocol(format!(
                    "an event it can't read: {error}"
                )));
            }
        };
        events.send(event).await.ok()?;
    }
}
