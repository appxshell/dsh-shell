use serde::{Deserialize, Serialize};
use serde_json::json;

use super::{CallError, sync};
use crate::{
    dsh::{Dsh, DshError},
    setup::{Lacking, Programs},
};

/// What stands between the person and their work, the first thing when there are several.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Status {
    /// dsh is being looked for, or started.
    Starting,
    /// dsh answers, and its agents can think.
    Ready,
    /// There is no Node.js, or none of a version that dsh runs on.
    NoNode,
    /// There is no such program as the dsh to start. The command installs it, and whatever else is missing.
    NotInstalled { command: String },
    /// dsh is of a version that our plugin isn't made for. The command installs the one that it is made for; there is none
    /// when this program is older than that dsh, and it is the one to update.
    OtherDsh {
        version: String,
        command: Option<String>,
    },
    /// dsh runs without our plugin, and can't be given it before the command has installed pnpm.
    NoPnpm { command: String },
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
    /// Whether it waits for the person to do something, which nobody tells us of.
    pub(super) fn can_be_helped(&self) -> bool {
        !matches!(self, Self::Starting | Self::Ready | Self::Offline { .. })
    }
}

impl From<DshError> for Status {
    fn from(error: DshError) -> Self {
        offline(&error)
    }
}

fn offline(error: &DshError) -> Status {
    Status::Offline {
        reason: error.to_string(),
    }
}

impl From<Lacking> for Status {
    fn from(lacking: Lacking) -> Self {
        match lacking {
            Lacking::Node => Self::NoNode,
            Lacking::Dsh { command } => Self::NotInstalled { command },
            Lacking::OtherDsh { version, command } => Self::OtherDsh { version, command },
            Lacking::Pnpm { command } => Self::NoPnpm { command },
        }
    }
}

/// How it stands when dsh couldn't be started or reached.
pub(super) async fn without_dsh(error: &DshError, programs: &Programs) -> Status {
    if matches!(error, DshError::NotStarted(_) | DshError::Exited(_))
        && let Some(lacking) = programs.lacking_to_run().await
    {
        return lacking.into();
    }
    offline(error)
}

/// How it stands with a dsh that answers.
pub(super) async fn look(dsh: &Dsh, programs: &Programs) -> Status {
    let wrong_plugin = match sync(dsh).await.map(drop) {
        Ok(()) => None,
        Err(CallError::NoPlugin) => Some(Status::NoPlugin),
        Err(CallError::OtherVersion(versions)) => Some(Status::OtherPlugin {
            dsh: versions.dsh,
            a2a: versions.a2a,
        }),
        Err(CallError::Dsh(error)) => return error.into(),
        // Only calls are refused so, and `Sync` is none.
        Err(CallError::UnknownMethod(_) | CallError::OnlyHere | CallError::Refused { .. }) => {
            unreachable!("Sync isn't called by a name")
        }
    };
    if let Some(wrong) = wrong_plugin {
        let lacking = programs.lacking_for_plugin().await;
        return lacking.map_or(wrong, Into::into);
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
