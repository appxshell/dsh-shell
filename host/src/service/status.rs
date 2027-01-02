use std::io;

use serde::{Deserialize, Serialize};
use serde_json::json;

use super::{CallError, sync};
use crate::dsh::{Dsh, DshError};

/// What stands between the person and their work, the first thing when there are several.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Status {
    /// dsh is being looked for, or started.
    Starting,
    /// dsh answers, and its agents can think.
    Ready,
    /// There is no such program as the dsh to start.
    NotInstalled,
    /// dsh runs without our plugin.
    NoPlugin,
    /// The plugin speaks other versions of the protocol than this host.
    OtherPlugin { dsh: String, a2a: String },
    /// dsh has no model key, nor an account to take its place.
    NoModelKey,
    /// dsh doesn't answer, and why. The host goes on trying.
    Offline { reason: String },
}

impl Status {
    /// Whether a person can change it without dsh being started again.
    pub(super) fn can_be_helped(&self) -> bool {
        matches!(
            self,
            Self::NoPlugin | Self::OtherPlugin { .. } | Self::NoModelKey
        )
    }
}

impl From<DshError> for Status {
    fn from(error: DshError) -> Self {
        match error {
            DshError::NotStarted(error) if error.kind() == io::ErrorKind::NotFound => {
                Self::NotInstalled
            }
            error => Self::Offline {
                reason: error.to_string(),
            },
        }
    }
}

/// How it stands with a dsh that answers.
pub(super) async fn look(dsh: &Dsh) -> Status {
    match sync(dsh).await.map(drop) {
        Err(CallError::NoPlugin) => return Status::NoPlugin,
        Err(CallError::OtherVersion(versions)) => {
            return Status::OtherPlugin {
                dsh: versions.dsh,
                a2a: versions.a2a,
            };
        }
        Err(CallError::Dsh(error)) => return error.into(),
        // Only calls are refused so, and `Sync` is none.
        Err(CallError::UnknownMethod(_) | CallError::OnlyHere | CallError::Refused { .. }) => {
            unreachable!("Sync isn't called by a name")
        }
        Ok(()) => {}
    }
    match can_think(dsh).await {
        Ok(true) => Status::Ready,
        Ok(false) => Status::NoModelKey,
        Err(error) => error.into(),
    }
}

/// Whether dsh has a model to ask.
async fn can_think(dsh: &Dsh) -> Result<bool, DshError> {
    let catalog = dsh.call("models/catalog", json!({})).await?;
    let some = |list: &str| {
        catalog[list]
            .as_array()
            .is_some_and(|list| !list.is_empty())
    };
    // One that can't say now which models it has still has what it takes to ask.
    Ok(some("groups") || some("failures"))
}
