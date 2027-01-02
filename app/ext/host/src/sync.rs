//! The protocol's `Sync`, as TSX reads it.

use std::sync::Arc;

use dsh_host::{dsh::Subscription, service::versions};
use nsh_core::prelude::*;
use tokio::{
    select,
    sync::{Mutex, Notify},
};

use crate::{failure::refused, off_engine};

/// Every change from now on, a `SyncFrame` as proto JSON each.
#[class(interface)]
pub struct SyncStream {
    frames: Arc<Mutex<Frames>>,
    closed: Arc<Notify>,
}

struct Frames {
    /// Whether the versions, which come first, have been given.
    begun: bool,
    /// `None` after the end.
    rest: Option<Subscription>,
}

impl SyncStream {
    pub(crate) fn new(rest: Subscription) -> Self {
        let frames = Frames {
            begun: false,
            rest: Some(rest),
        };
        Self {
            frames: Arc::new(Mutex::new(frames)),
            closed: Arc::default(),
        }
    }
}

#[class]
impl SyncStream {
    /// The next frame; `null` once dsh has ended the stream, and after `close`. Opening it again tells why dsh did.
    pub async fn next(this: Instance<SyncStream>) -> Result<Option<String>, JsError> {
        let (frames, closed) =
            this.with(|stream| (Arc::clone(&stream.frames), Arc::clone(&stream.closed)));
        off_engine(async move {
            let mut frames = frames.lock().await;
            if !std::mem::replace(&mut frames.begun, true) {
                return Ok(Some(versions().to_string()));
            }
            let Some(rest) = &mut frames.rest else {
                return Ok(None);
            };
            let frame = select! {
                frame = rest.next() => frame,
                () = closed.notified() => None,
            };
            match frame {
                Some(Ok(frame)) => Ok(Some(frame.to_string())),
                Some(Err(error)) => Err(refused(error.into())),
                None => {
                    frames.rest = None;
                    Ok(None)
                }
            }
        })
        .await
    }

    /// Lets go of the stream, also while `next` waits.
    pub async fn close(this: Instance<SyncStream>) {
        let (frames, closed) =
            this.with(|stream| (Arc::clone(&stream.frames), Arc::clone(&stream.closed)));
        off_engine(async move {
            closed.notify_one();
            frames.lock().await.rest = None;
        })
        .await;
    }
}
