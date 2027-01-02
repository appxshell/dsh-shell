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
use futures_util::{StreamExt, stream};
use serde_json::{Map, Value, json};

use crate::service::{CallError, Service, versions};

type Answer = Result<Json<Value>, Refusal>;
/// A request's fields, as the query has them.
type Fields = Query<Map<String, Value>>;

/// Answers the devices from this service.
pub(crate) fn requests(service: Arc<Service>) -> Router {
    Router::new()
        .route("/spaces", get(list_spaces))
        .route("/tasks", get(list_tasks))
        .route("/tasks/{id}", get(get_task))
        .route("/deliverables", get(list_deliverables))
        .route("/sync", get(sync))
        .fallback(unknown)
        .method_not_allowed_fallback(unknown)
        .with_state(service)
}

async fn list_spaces(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "ListSpaces", fields).await
}

async fn list_tasks(State(service): State<Arc<Service>>, Query(mut fields): Fields) -> Answer {
    // All of a query is text. Proto JSON takes numbers, times and names as text too, but not this.
    if let Some(include) = fields.get_mut("includeArtifacts")
        && let Some(Ok(yes)) = include.as_str().map(str::parse::<bool>)
    {
        *include = yes.into();
    }
    call(&service, "ListTasks", fields).await
}

async fn get_task(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    Query(mut fields): Fields,
) -> Answer {
    fields.insert("id".into(), id.into());
    call(&service, "GetTask", fields).await
}

async fn list_deliverables(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "ListDeliverables", fields).await
}

async fn call(service: &Service, method: &str, fields: Map<String, Value>) -> Answer {
    Ok(Json(service.call(method, fields.into()).await?))
}

/// Passes on every change, a line each, until the device has had enough or the stream from dsh ends. Why it ended, the
/// device hears when it asks again.
async fn sync(State(service): State<Arc<Service>>) -> Result<Response, Refusal> {
    let frames = service.sync().await?;
    let changes = stream::unfold(frames, |mut frames| async {
        let frame = frames.next().await?.ok()?;
        Some((frame, frames))
    });
    let lines = stream::once(ready(versions()))
        .chain(changes)
        .map(|frame| Ok::<_, Infallible>(format!("{frame}\n")));
    let kind = [(CONTENT_TYPE, "application/x-ndjson")];
    Ok((kind, Body::from_stream(lines)).into_response())
}

async fn unknown(uri: Uri) -> Refusal {
    Refusal(CallError::UnknownMethod(uri.path().into()))
}

/// An error as the device gets it: a status, a name to act on, and words for a log.
struct Refusal(CallError);

impl From<CallError> for Refusal {
    fn from(error: CallError) -> Self {
        Self(error)
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let Self(error) = self;
        let name = error.name();
        let status = match name {
            "MethodNotFoundError" | "TaskNotFoundError" => StatusCode::NOT_FOUND,
            "InvalidParamsError" => StatusCode::BAD_REQUEST,
            "InternalError" => StatusCode::INTERNAL_SERVER_ERROR,
            _ => StatusCode::SERVICE_UNAVAILABLE,
        };
        let error = json!({ "name": name, "message": error.to_string() });
        (status, Json(json!({ "error": error }))).into_response()
    }
}
