//! Carries the DSH protocol between the apps and our plugin in dsh, which implements it. What passes through is proto
//! JSON, untouched; only the versions at the start of a [`sync`] are read here.

use dsh_protocol::{A2A_VERSION, DSH_VERSION, dsh::Versions};
use serde_json::{Value, json};
use thiserror::Error;

use crate::dsh::{Dsh, DshError, Subscription};

/// The plugin's namespace among dsh's Remote methods.
const PLUGIN: &str = "dshShell";
/// What an app may call. Nothing else of dsh, or of the plugin, can be reached from outside this computer.
const METHODS: [&str; 4] = ["GetTask", "ListDeliverables", "ListSpaces", "ListTasks"];

#[derive(Debug, Error)]
pub enum RelayError {
    #[error("the DSH protocol has no method `{0}`")]
    UnknownMethod(String),
    #[error("dsh runs without the DSH Shell plugin")]
    NoPlugin,
    #[error(
        "the DSH Shell plugin in dsh speaks the DSH protocol {} with A2A {}, and this server {DSH_VERSION} with {A2A_VERSION}",
        .0.dsh, .0.a2a
    )]
    OtherVersion(Versions),
    #[error(transparent)]
    Dsh(DshError),
}

impl From<DshError> for RelayError {
    fn from(error: DshError) -> Self {
        match error {
            DshError::Refused { code, .. } if code == "gateway/invocation-unavailable" => {
                Self::NoPlugin
            }
            error => Self::Dsh(error),
        }
    }
}

/// Calls a method of the DSH protocol. The request and the answer are proto JSON.
pub async fn call(dsh: &Dsh, method: &str, request: Value) -> Result<Value, RelayError> {
    if !METHODS.contains(&method) {
        return Err(RelayError::UnknownMethod(method.into()));
    }
    let answer = dsh
        .call(&format!("{PLUGIN}/{method}"), json!({ "request": request }))
        .await?;
    Ok(answer)
}

/// Opens the protocol's `Sync` stream, once the plugin has said that it speaks the same versions. Every item is a
/// `SyncFrame` as proto JSON. Whoever opens it reads the lists after that, and has missed nothing.
pub async fn sync(dsh: &Dsh) -> Result<Subscription, RelayError> {
    let mut frames = dsh.subscribe(&format!("{PLUGIN}/Sync"), json!({}))?;
    let mut first = frames.next().await.ok_or(DshError::Disconnected)??;
    let versions: Versions = serde_json::from_value(first["versions"].take())
        .map_err(|error| DshError::Protocol(format!("Sync didn't start with versions: {error}")))?;
    if (versions.dsh.as_str(), versions.a2a.as_str()) != (DSH_VERSION, A2A_VERSION) {
        return Err(RelayError::OtherVersion(versions));
    }
    Ok(frames)
}
