//! How things stand, as TSX sees it.

use dsh_host::service;
use nsh_core::prelude::*;

/// What stands between the person and their work, the first thing when there are several.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
#[prop(tag = "state", rename = "HostStatus")]
pub enum Status {
    /// dsh is being looked for, or started. Also before the host runs.
    #[default]
    Starting,
    /// dsh answers, and its agents can think.
    Ready,
    /// There is no dsh on this computer.
    NotInstalled,
    /// dsh runs without our plugin.
    NoPlugin,
    /// The plugin is of another version than this app.
    OtherPlugin,
    /// dsh has no model to ask.
    NoModelKey,
    /// dsh doesn't answer, and the host goes on trying.
    Offline {
        /// Why, for a log.
        reason: String,
    },
}

impl From<service::Status> for Status {
    fn from(status: service::Status) -> Self {
        match status {
            service::Status::Starting => Self::Starting,
            service::Status::Ready => Self::Ready,
            service::Status::NotInstalled => Self::NotInstalled,
            service::Status::NoPlugin => Self::NoPlugin,
            service::Status::OtherPlugin { .. } => Self::OtherPlugin,
            service::Status::NoModelKey => Self::NoModelKey,
            service::Status::Offline { reason } => Self::Offline { reason },
        }
    }
}
