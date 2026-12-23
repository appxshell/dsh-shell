//! Every subscription to dsh shares one WebSocket, `/api/remote.mux`. One task owns the socket; subscriptions talk to
//! it over channels, so a slow reader never holds up the socket. That matters: dsh closes a socket that leaves two of
//! its pings, sent every two seconds, unanswered.

use std::{collections::HashMap, time::Duration};

use futures_util::{SinkExt, StreamExt};
use reqwest::{
    Url,
    header::{COOKIE, HeaderValue},
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::{
    net::TcpStream,
    sync::{mpsc, oneshot},
    task::coop::consume_budget,
    time::{Instant, sleep_until, timeout},
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async_with_config,
    tungstenite::{Message, client::IntoClientRequest, protocol::WebSocketConfig},
};

use super::DshError;

/// Items a subscription may fall behind before it is closed.
const INBOX: usize = 4096;
/// A session's opening snapshot is one message and can be large.
const LARGEST_MESSAGE: usize = 256 << 20;
/// After this long without a word from dsh, ask whether it is there; after as long again, give up.
const QUIET: Duration = Duration::from_secs(15);

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// The subscriptions of one connection to dsh.
#[derive(Clone)]
pub(super) struct Streams {
    commands: mpsc::UnboundedSender<Command>,
}

enum Command {
    Open {
        request: String,
        id: u64,
        inbox: Inbox,
    },
    Cancel {
        id: u64,
    },
}

/// The socket's end of a subscription. Dropping it without an ending means the connection was lost.
struct Inbox {
    items: mpsc::Sender<Value>,
    ending: oneshot::Sender<Result<(), DshError>>,
}

/// What dsh sends on the socket.
#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
enum Frame {
    Item {
        stream_id: String,
        #[serde(default)]
        value: Value,
    },
    End {
        stream_id: String,
    },
    Error {
        stream_id: String,
        error: Refusal,
    },
}

/// An error as dsh writes it, in calls and subscriptions alike.
#[derive(Deserialize)]
pub(super) struct Refusal {
    code: String,
    message: String,
}

impl From<Refusal> for DshError {
    fn from(Refusal { code, message }: Refusal) -> Self {
        Self::Refused { code, message }
    }
}

impl Streams {
    pub(super) async fn connect(origin: &Url, cookie: &HeaderValue) -> Result<Self, DshError> {
        let mut url = origin.join("api/remote.mux").expect("a valid path");
        url.set_scheme("ws").expect("http becomes ws");
        let mut request = url
            .as_str()
            .into_client_request()
            .map_err(|error| DshError::Unreachable(error.into()))?;
        request.headers_mut().insert(COOKIE, cookie.clone());

        let config = WebSocketConfig::default()
            .max_message_size(Some(LARGEST_MESSAGE))
            .max_frame_size(Some(LARGEST_MESSAGE));
        let (socket, _) = connect_async_with_config(request, Some(config), true)
            .await
            .map_err(|error| DshError::Unreachable(error.into()))?;

        let (commands, inbox) = mpsc::unbounded_channel();
        // Ends with the socket, or once every `Streams` and `Subscription` of this connection is gone.
        tokio::spawn(carry(socket, inbox));
        Ok(Self { commands })
    }

    pub(super) fn open(
        &self,
        id: u64,
        method: &str,
        args: Value,
    ) -> Result<Subscription, DshError> {
        let (items, received) = mpsc::channel(INBOX);
        let (ending, ended) = oneshot::channel();
        let request = json!({
            "type": "open", "streamId": id.to_string(), "endpoint": method, "payload": { "args": args },
        });
        let open = Command::Open {
            request: request.to_string(),
            id,
            inbox: Inbox { items, ending },
        };
        self.commands
            .send(open)
            .map_err(|_| DshError::Disconnected)?;
        Ok(Subscription {
            id,
            items: received,
            ending: Some(ended),
            commands: self.commands.clone(),
        })
    }
}

/// A stream of items from dsh. Dropping it cancels it.
pub struct Subscription {
    id: u64,
    items: mpsc::Receiver<Value>,
    /// `None` once the ending was told.
    ending: Option<oneshot::Receiver<Result<(), DshError>>>,
    commands: mpsc::UnboundedSender<Command>,
}

impl Subscription {
    /// The next item, `None` after the last. A subscription that didn't end by itself gives its error once, after the
    /// items that came before it; with [`DshError::Disconnected`] and [`DshError::Lagged`], subscribe again.
    pub async fn next(&mut self) -> Option<Result<Value, DshError>> {
        if let Some(item) = self.items.recv().await {
            return Some(Ok(item));
        }
        match self.ending.take()?.await {
            Ok(Ok(())) => None,
            Ok(Err(error)) => Some(Err(error)),
            Err(_) => Some(Err(DshError::Disconnected)),
        }
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        // Nothing to cancel when it has ended or the connection is gone.
        if self.ending.is_some() {
            let _ = self.commands.send(Command::Cancel { id: self.id });
        }
    }
}

/// Carries frames between the socket and the subscriptions until either side is done.
async fn carry(mut socket: Socket, mut commands: mpsc::UnboundedReceiver<Command>) {
    let mut inboxes: HashMap<String, Inbox> = HashMap::new();
    let mut heard = Instant::now();
    let mut asked = false;

    loop {
        let send = tokio::select! {
            command = commands.recv() => match command {
                Some(Command::Open { request, id, inbox }) => {
                    inboxes.insert(id.to_string(), inbox);
                    Message::text(request)
                }
                // dsh ignores the end of a stream it has already finished.
                Some(Command::Cancel { id }) => {
                    inboxes.remove(&id.to_string());
                    cancel(&id.to_string())
                }
                None => {
                    let _ = timeout(QUIET, socket.close(None)).await;
                    return;
                }
            },
            message = socket.next() => {
                heard = Instant::now();
                asked = false;
                match message {
                    Some(Ok(Message::Text(text))) => match deliver(&text, &mut inboxes) {
                        Ok(None) => {
                            // A burst is read from memory without ever waiting. Give the readers their turn.
                            consume_budget().await;
                            continue;
                        }
                        Ok(Some(lagging)) => cancel(&lagging),
                        Err(_) => return,
                    },
                    // The library answers pings itself, the next time the socket is read.
                    Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
                    _ => return,
                }
            },
            () = sleep_until(heard + QUIET * if asked { 2 } else { 1 }) => {
                if asked {
                    return;
                }
                asked = true;
                Message::Ping(Default::default())
            }
        };
        if !matches!(timeout(QUIET, socket.send(send)).await, Ok(Ok(()))) {
            return;
        }
    }
}

fn cancel(id: &str) -> Message {
    Message::text(json!({ "type": "cancel", "streamId": id }).to_string())
}

/// Hands one frame to its subscription. Returns the subscription's id when it was too far behind to take it.
fn deliver(
    text: &str,
    inboxes: &mut HashMap<String, Inbox>,
) -> Result<Option<String>, serde_json::Error> {
    let (id, ending) = match serde_json::from_str(text)? {
        Frame::Item { stream_id, value } => {
            // A subscription that was just dropped can still have items on the way.
            let Some(inbox) = inboxes.get(&stream_id) else {
                return Ok(None);
            };
            if inbox.items.try_send(value).is_ok() {
                return Ok(None);
            }
            if let Some(inbox) = inboxes.remove(&stream_id) {
                let _ = inbox.ending.send(Err(DshError::Lagged));
            }
            return Ok(Some(stream_id));
        }
        Frame::End { stream_id } => (stream_id, Ok(())),
        Frame::Error { stream_id, error } => (stream_id, Err(error.into())),
    };
    if let Some(inbox) = inboxes.remove(&id) {
        // The subscription may just have been dropped.
        let _ = inbox.ending.send(ending);
    }
    Ok(None)
}
