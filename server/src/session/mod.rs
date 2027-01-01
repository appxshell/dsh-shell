//! What a paired device can ask: the DSH protocol's methods, as HTTP that link carries. `docs/reference/protocol.md` has
//! the paths. Which device it is, link has settled before.

use std::{convert::Infallible, future::ready, sync::Arc};

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{StatusCode, Uri, header::CONTENT_TYPE},
    response::{IntoResponse, Response},
    routing::get,
};
use dsh_protocol::{A2A_VERSION, DSH_VERSION};
use futures_util::{StreamExt, stream};
use serde_json::{Map, Value, json};

use crate::{
    dsh::{Dsh, DshError},
    relay::{self, RelayError},
};

type Answer = Result<Json<Value>, Refusal>;
/// A request's fields, as the query has them.
type Fields = Query<Map<String, Value>>;

/// Answers the devices, each request from this dsh.
pub fn service(dsh: Arc<Dsh>) -> Router {
    Router::new()
        .route("/spaces", get(list_spaces))
        .route("/tasks", get(list_tasks))
        .route("/tasks/{id}", get(get_task))
        .route("/deliverables", get(list_deliverables))
        .route("/sync", get(sync))
        .fallback(unknown)
        .method_not_allowed_fallback(unknown)
        .with_state(dsh)
}

async fn list_spaces(State(dsh): State<Arc<Dsh>>, Query(fields): Fields) -> Answer {
    call(&dsh, "ListSpaces", fields).await
}

async fn list_tasks(State(dsh): State<Arc<Dsh>>, Query(mut fields): Fields) -> Answer {
    // All of a query is text. Proto JSON takes numbers, times and names as text too, but not this.
    if let Some(include) = fields.get_mut("includeArtifacts")
        && let Some(Ok(yes)) = include.as_str().map(str::parse::<bool>)
    {
        *include = yes.into();
    }
    call(&dsh, "ListTasks", fields).await
}

async fn get_task(
    State(dsh): State<Arc<Dsh>>,
    Path(id): Path<String>,
    Query(mut fields): Fields,
) -> Answer {
    fields.insert("id".into(), id.into());
    call(&dsh, "GetTask", fields).await
}

async fn list_deliverables(State(dsh): State<Arc<Dsh>>, Query(fields): Fields) -> Answer {
    call(&dsh, "ListDeliverables", fields).await
}

async fn call(dsh: &Dsh, method: &str, fields: Map<String, Value>) -> Answer {
    Ok(Json(relay::call(dsh, method, fields.into()).await?))
}

/// Passes on every change, a line each, until the device has had enough or the stream from dsh ends. Why it ended, the
/// device hears when it asks again.
async fn sync(State(dsh): State<Arc<Dsh>>) -> Result<Response, Refusal> {
    let frames = relay::sync(&dsh).await?;
    // The plugin's, which are this server's too.
    let versions = json!({ "versions": { "dsh": DSH_VERSION, "a2a": A2A_VERSION } });
    let changes = stream::unfold(frames, |mut frames| async {
        let frame = frames.next().await?.ok()?;
        Some((frame, frames))
    });
    let lines = stream::once(ready(versions))
        .chain(changes)
        .map(|frame| Ok::<_, Infallible>(format!("{frame}\n")));
    let kind = [(CONTENT_TYPE, "application/x-ndjson")];
    Ok((kind, Body::from_stream(lines)).into_response())
}

async fn unknown(uri: Uri) -> Refusal {
    Refusal(RelayError::UnknownMethod(uri.path().into()))
}

/// An error as the device gets it: a status, a name to act on, and words for a log.
struct Refusal(RelayError);

impl From<RelayError> for Refusal {
    fn from(error: RelayError) -> Self {
        Self(error)
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let Self(error) = self;
        let (status, name) = match &error {
            RelayError::UnknownMethod(_) => (StatusCode::NOT_FOUND, "MethodNotFoundError"),
            RelayError::NoPlugin => (StatusCode::SERVICE_UNAVAILABLE, "dshNoPluginError"),
            RelayError::OtherVersion(_) => {
                (StatusCode::SERVICE_UNAVAILABLE, "dshOtherVersionError")
            }
            // The plugin's own, under A2A's names.
            RelayError::Dsh(DshError::Refused { code, .. }) if code == "InvalidParamsError" => {
                (StatusCode::BAD_REQUEST, "InvalidParamsError")
            }
            RelayError::Dsh(DshError::Refused { code, .. }) if code == "TaskNotFoundError" => {
                (StatusCode::NOT_FOUND, "TaskNotFoundError")
            }
            RelayError::Dsh(DshError::Refused { .. } | DshError::Protocol(_)) => {
                (StatusCode::INTERNAL_SERVER_ERROR, "InternalError")
            }
            RelayError::Dsh(_) => (StatusCode::SERVICE_UNAVAILABLE, "dshOfflineError"),
        };
        let error = json!({ "name": name, "message": error.to_string() });
        (status, Json(json!({ "error": error }))).into_response()
    }
}
