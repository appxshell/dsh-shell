//! What a paired device can do once it is connected: call the DSH protocol's methods and follow `Sync`, each on a link
//! stream of its own. `docs/reference/protocol.md` says what goes over one. Which device it is, link has settled before.

use std::pin::pin;

use dsh_protocol::{A2A_VERSION, DSH_VERSION};
use futures_util::{StreamExt, stream::FuturesUnordered};
use link_core::{
    Host,
    iroh::endpoint::{Connection, RecvStream, SendStream, WriteError},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    dsh::{Dsh, DshError},
    relay::{self, RelayError},
};

/// The longest call it reads, in bytes.
const LONGEST_CALL: usize = 1024 * 1024;
/// Before answers, which have 0: a change is small, and a person waits to see it.
const SYNC_PRIORITY: i32 = 1;

#[derive(Deserialize)]
struct Call {
    method: String,
    #[serde(default)]
    request: Value,
}

/// Serves every device that connects, until the host stops. Dropping this ends what it was doing for them.
pub async fn serve(host: &Host, dsh: &Dsh) {
    let mut devices = FuturesUnordered::new();
    loop {
        tokio::select! {
            arrival = host.accept() => match arrival {
                Some(arrival) => devices.push(attend(arrival.connection, dsh)),
                None => return,
            },
            Some(()) = devices.next() => {}
        }
    }
}

/// Answers a device's streams, all at once, until its connection ends.
async fn attend(connection: Connection, dsh: &Dsh) {
    let mut streams = FuturesUnordered::new();
    loop {
        tokio::select! {
            opened = connection.accept_bi() => match opened {
                Ok((send, receive)) => streams.push(answer(send, receive, dsh)),
                Err(_) => return,
            },
            Some(()) = streams.next() => {}
        }
    }
}

async fn answer(mut send: SendStream, mut receive: RecvStream, dsh: &Dsh) {
    // It broke off, or said too much.
    let Ok(call) = receive.read_to_end(LONGEST_CALL).await else {
        return;
    };
    let failed = match serde_json::from_slice(&call) {
        Ok(Call { method, .. }) if method == "Sync" => sync(&mut send, dsh).await,
        Ok(Call { method, request }) => match relay::call(dsh, &method, request).await {
            Ok(result) => say(&mut send, &json!({ "result": result })).await,
            Err(error) => say(&mut send, &failure(&error)).await,
        },
        Err(error) => {
            let error = json!({ "name": "InvalidRequestError", "message": error.to_string() });
            say(&mut send, &json!({ "error": error })).await
        }
    };
    if failed.is_ok() {
        // Fails only when the device has already left.
        let _ = send.finish();
    }
}

/// Passes on every change until the device has had enough, or the stream from dsh ends, and then says why.
async fn sync(send: &mut SendStream, dsh: &Dsh) -> Result<(), WriteError> {
    let _ = send.set_priority(SYNC_PRIORITY);
    let mut frames = match relay::sync(dsh).await {
        Ok(frames) => frames,
        Err(error) => return say(send, &failure(&error)).await,
    };
    // The plugin's, which are this server's too.
    let versions = json!({ "versions": { "dsh": DSH_VERSION, "a2a": A2A_VERSION } });
    say(send, &json!({ "result": versions })).await?;

    let mut left = pin!(send.stopped());
    loop {
        let frame = tokio::select! {
            _ = &mut left => return Ok(()),
            frame = frames.next() => frame.unwrap_or(Err(DshError::Disconnected)),
        };
        match frame {
            Ok(frame) => say(send, &json!({ "result": frame })).await?,
            Err(error) => return say(send, &failure(&error.into())).await,
        }
    }
}

/// Writes one answer: JSON on a line of its own.
async fn say(send: &mut SendStream, answer: &Value) -> Result<(), WriteError> {
    send.write_all(format!("{answer}\n").as_bytes()).await
}

/// An error as the device gets it: a name to act on, and words for a log.
fn failure(error: &RelayError) -> Value {
    let (name, message) = match error {
        RelayError::UnknownMethod(_) => ("MethodNotFoundError", error.to_string()),
        RelayError::NoPlugin => ("dshNoPluginError", error.to_string()),
        RelayError::OtherVersion(_) => ("dshOtherVersionError", error.to_string()),
        // The plugin's own, under A2A's names.
        RelayError::Dsh(DshError::Refused { code, message })
            if matches!(code.as_str(), "InvalidParamsError" | "TaskNotFoundError") =>
        {
            (code.as_str(), message.clone())
        }
        RelayError::Dsh(DshError::Refused { .. } | DshError::Protocol(_)) => {
            ("InternalError", error.to_string())
        }
        RelayError::Dsh(_) => ("dshOfflineError", error.to_string()),
    };
    json!({ "error": { "name": name, "message": message } })
}
