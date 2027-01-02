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
    /// There is no Node.js that dsh runs on.
    NoNode,
    /// There is no dsh on this computer.
    NotInstalled {
        /// What installs it in a terminal.
        command: String,
    },
    /// dsh is of a version that this app isn't made for.
    OtherDsh {
        /// The version that is there.
        version: String,
        /// What installs the right one in a terminal; `null` when dsh is the newer of the two, and the app is to be updated.
        command: Option<String>,
    },
    /// dsh runs without our plugin, and can't add one before pnpm is there.
    NoPnpm {
        /// What installs pnpm in a terminal.
        command: String,
    },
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
            service::Status::NoNode => Self::NoNode,
            service::Status::NotInstalled { command } => Self::NotInstalled { command },
            service::Status::OtherDsh { version, command } => Self::OtherDsh { version, command },
            service::Status::NoPnpm { command } => Self::NoPnpm { command },
            service::Status::NoPlugin => Self::NoPlugin,
            service::Status::OtherPlugin { .. } => Self::OtherPlugin,
            service::Status::NoModelKey => Self::NoModelKey,
            service::Status::Offline { reason } => Self::Offline { reason },
        }
    }
}
