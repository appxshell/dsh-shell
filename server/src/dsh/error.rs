use std::{io, process::ExitStatus, time::Duration};

use thiserror::Error;

/// What goes wrong between the server and dsh. No message holds the launch token.
#[derive(Debug, Error)]
pub enum DshError {
    #[error("dsh can't be started: {0}")]
    NotStarted(#[source] io::Error),
    #[error("dsh stopped before it was ready ({0})")]
    Exited(ExitStatus),
    #[error("dsh wasn't ready within {} seconds", .0.as_secs())]
    StartTimedOut(Duration),
    #[error("dsh can't be reached: {0}")]
    Unreachable(#[source] Box<dyn std::error::Error + Send + Sync>),
    /// The launch token belongs to one run of dsh, so a dsh that was restarted refuses the old one.
    #[error("dsh refused the launch token; it changes every time dsh starts")]
    SignInRefused,
    /// dsh answered a call or a subscription with an error of its own.
    #[error("dsh refused: {message} ({code})")]
    Refused { code: String, message: String },
    #[error("the connection to dsh was lost")]
    Disconnected,
    #[error("a subscription fell too far behind and was closed")]
    Lagged,
    #[error("dsh answered in a way this server doesn't understand: {0}")]
    Protocol(String),
}

impl From<reqwest::Error> for DshError {
    fn from(error: reqwest::Error) -> Self {
        // The address can carry the launch token.
        Self::Unreachable(error.without_url().into())
    }
}
