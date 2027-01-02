//! What a paired device can ask: the DSH protocol's methods, as HTTP that link carries. `docs/reference/protocol.md` has
//! the paths. Which device it is, link has settled before.

use std::{convert::Infallible, future::ready, sync::Arc};

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{StatusCode, Uri, header::CONTENT_TYPE},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post},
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
        .route("/spaces", get(list_spaces).post(create_space))
        .route("/spaces/{id}", patch(update_space))
        .route("/spaces/{id}/members", post(add_member))
        .route("/spaces/{id}/members/{bot}", delete(remove_member))
        .route("/spaces/{id}/timeline", get(list_space_timeline))
        .route("/spaces/{id}/activity", get(list_space_activity))
        .route("/spaces/{id}/contents", get(get_space_contents))
        .route("/spaces/{id}/mcpServers", post(add_mcp_server))
        .route(
            "/spaces/{id}/mcpServers/{server}",
            delete(remove_mcp_server),
        )
        .route("/spaces/{id}/skills", post(save_skill))
        .route("/spaces/{id}/skills/{skill}", delete(remove_skill))
        .route("/message:send", post(send_message))
        .route("/tasks", get(list_tasks))
        .route("/tasks/{id}", get(get_task).post(act_on_task))
        .route("/deliverables", get(list_deliverables))
        .route("/memory", get(list_memory).post(edit_memory))
        .route("/memory:delete", post(delete_memory))
        .route("/schedules", get(list_schedules).post(create_schedule))
        .route(
            "/schedules/{id}",
            patch(update_schedule).delete(delete_schedule),
        )
        .route("/schedules/{id}/runs", post(run_schedule))
        .route("/files", get(open_file))
        .route("/previews", get(render_preview))
        .route("/sync", get(sync))
        .fallback(unknown)
        .method_not_allowed_fallback(unknown)
        .with_state(service)
}

async fn list_spaces(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "ListSpaces", fields.into()).await
}

async fn create_space(State(service): State<Arc<Service>>, body: String) -> Answer {
    let request = in_body(&body);
    names_no_folder(&request["folders"])?;
    call(&service, "CreateSpace", request).await
}

async fn update_space(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    body: String,
) -> Answer {
    let request = in_space(&body, id);
    names_no_folder(&request["folders"]["folders"])?;
    call(&service, "UpdateSpace", request).await
}

/// A device that got into the wrong hands could otherwise have agents look into any folder here. Those that a Space works
/// in already go by their ids.
fn names_no_folder(folders: &Value) -> Result<(), CallError> {
    let mut folders = folders.as_array().into_iter().flatten();
    if folders.any(|folder| folder.get("path").is_some()) {
        return Err(CallError::OnlyHere);
    }
    Ok(())
}

async fn add_member(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    body: String,
) -> Answer {
    call(&service, "AddMember", in_space(&body, id)).await
}

async fn remove_member(
    State(service): State<Arc<Service>>,
    Path((id, bot)): Path<(String, String)>,
) -> Answer {
    let request = json!({ "spaceId": id, "botId": bot });
    call(&service, "RemoveMember", request).await
}

async fn list_space_timeline(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    Query(mut fields): Fields,
) -> Answer {
    fields.insert("spaceId".into(), id.into());
    call(&service, "ListSpaceTimeline", fields.into()).await
}

async fn list_space_activity(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    Query(mut fields): Fields,
) -> Answer {
    fields.insert("spaceId".into(), id.into());
    call(&service, "ListSpaceActivity", fields.into()).await
}

async fn get_space_contents(State(service): State<Arc<Service>>, Path(id): Path<String>) -> Answer {
    call(&service, "GetSpaceContents", json!({ "spaceId": id })).await
}

async fn add_mcp_server(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    body: String,
) -> Answer {
    let request = in_space(&body, id);
    // A device that got into the wrong hands could otherwise run anything here.
    if ["commandLine", "command_line"]
        .iter()
        .any(|field| request.get(field).is_some())
    {
        return Err(CallError::OnlyHere.into());
    }
    call(&service, "AddMcpServer", request).await
}

async fn remove_mcp_server(
    State(service): State<Arc<Service>>,
    Path((id, server)): Path<(String, String)>,
) -> Answer {
    let request = json!({ "spaceId": id, "serverId": server });
    call(&service, "RemoveMcpServer", request).await
}

async fn save_skill(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    body: String,
) -> Answer {
    call(&service, "SaveSkill", in_space(&body, id)).await
}

async fn remove_skill(
    State(service): State<Arc<Service>>,
    Path((id, skill)): Path<(String, String)>,
) -> Answer {
    let request = json!({ "spaceId": id, "skillId": skill });
    call(&service, "RemoveSkill", request).await
}

async fn send_message(State(service): State<Arc<Service>>, body: String) -> Answer {
    call(&service, "SendMessage", in_body(&body)).await
}

async fn list_tasks(State(service): State<Arc<Service>>, Query(mut fields): Fields) -> Answer {
    // All of a query is text. Proto JSON takes numbers, times and names as text too, but not this.
    if let Some(include) = fields.get_mut("includeArtifacts")
        && let Some(Ok(yes)) = include.as_str().map(str::parse::<bool>)
    {
        *include = yes.into();
    }
    call(&service, "ListTasks", fields.into()).await
}

async fn get_task(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    Query(mut fields): Fields,
) -> Answer {
    fields.insert("id".into(), id.into());
    call(&service, "GetTask", fields.into()).await
}

/// A2A puts what is done to a task after its id: `/tasks/{id}:cancel`. Routes have no way to say that.
async fn act_on_task(
    State(service): State<Arc<Service>>,
    Path(task): Path<String>,
    uri: Uri,
) -> Answer {
    match task.rsplit_once(':') {
        Some((id, "cancel")) => call(&service, "CancelTask", json!({ "id": id })).await,
        _ => Err(CallError::UnknownMethod(uri.path().into()).into()),
    }
}

async fn list_deliverables(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "ListDeliverables", fields.into()).await
}

async fn list_memory(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "ListMemory", fields.into()).await
}

async fn edit_memory(State(service): State<Arc<Service>>, body: String) -> Answer {
    call(&service, "EditMemory", in_body(&body)).await
}

async fn delete_memory(State(service): State<Arc<Service>>, body: String) -> Answer {
    call(&service, "DeleteMemory", in_body(&body)).await
}

async fn list_schedules(State(service): State<Arc<Service>>) -> Answer {
    call(&service, "ListSchedules", json!({})).await
}

async fn create_schedule(State(service): State<Arc<Service>>, body: String) -> Answer {
    call(&service, "CreateSchedule", in_body(&body)).await
}

async fn update_schedule(
    State(service): State<Arc<Service>>,
    Path(id): Path<String>,
    body: String,
) -> Answer {
    let mut request = in_body(&body);
    if let Some(fields) = request.as_object_mut() {
        fields.insert("scheduleId".into(), id.into());
    }
    call(&service, "UpdateSchedule", request).await
}

async fn run_schedule(State(service): State<Arc<Service>>, Path(id): Path<String>) -> Answer {
    call(&service, "RunSchedule", json!({ "scheduleId": id })).await
}

async fn delete_schedule(State(service): State<Arc<Service>>, Path(id): Path<String>) -> Answer {
    call(&service, "DeleteSchedule", json!({ "scheduleId": id })).await
}

async fn open_file(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "OpenFile", fields.into()).await
}

async fn render_preview(State(service): State<Arc<Service>>, Query(fields): Fields) -> Answer {
    call(&service, "RenderPreview", fields.into()).await
}

/// What isn't JSON is no request either, and the plugin says so.
fn in_body(body: &str) -> Value {
    serde_json::from_str(body).unwrap_or(Value::Null)
}

/// The same for a Space that the path names.
fn in_space(body: &str, id: String) -> Value {
    let mut request = in_body(body);
    if let Some(fields) = request.as_object_mut() {
        fields.insert("spaceId".into(), id.into());
    }
    request
}

async fn call(service: &Service, method: &str, request: Value) -> Answer {
    Ok(Json(service.call(method, request).await?))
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
            "MethodNotFoundError" | "TaskNotFoundError" | "dshNoFileError" => StatusCode::NOT_FOUND,
            "ContentTypeNotSupportedError" | "InvalidParamsError" | "UnsupportedOperationError" => {
                StatusCode::BAD_REQUEST
            }
            "dshOnlyHereError" => StatusCode::FORBIDDEN,
            "dshFolderNotAllowedError"
            | "dshNoFolderError"
            | "dshNoPreviewError"
            | "dshServerFailedError" => StatusCode::UNPROCESSABLE_ENTITY,
            "TaskNotCancelableError" | "dshNotWaitingError" => StatusCode::CONFLICT,
            "InternalError" => StatusCode::INTERNAL_SERVER_ERROR,
            _ => StatusCode::SERVICE_UNAVAILABLE,
        };
        let error = json!({ "name": name, "message": error.to_string() });
        (status, Json(json!({ "error": error }))).into_response()
    }
}
