//! What a paired device gets from the host over link: the protocol's paths, and what it hears when something is wrong.

use crate::{
    decisions::{decisions, reply},
    lab::{Lab, PATIENCE, Session, stands, texts},
    protocol::{call, details, hand, say, state, until},
};
use dsh_host::{Host, service::Status};
use dsh_protocol::{
    A2A_VERSION, DSH_VERSION,
    a2a::{ListTasksResponse, TaskState, stream_response},
    dsh::{ListSpacesResponse, SyncFrame, sync_frame::Payload},
};
use serde_json::{Value, json};
use std::time::Duration;
use tempfile::TempDir;
use tokio::time::timeout;
use xshell_link_rust::{
    Body, Client, ClientConfig, KeyStore,
    http::{Method, Request, Response, StatusCode},
    iroh::{EndpointId, RelayMode},
};

/// A device that has paired with a host.
pub struct Phone {
    client: Client,
    host: EndpointId,
    _folder: TempDir,
}

impl Phone {
    pub async fn pair(code: &str) -> Self {
        Self::try_pair(code).await.unwrap()
    }

    /// `None` when the host doesn't let it in.
    pub async fn try_pair(code: &str) -> Option<Self> {
        let folder = tempfile::tempdir().unwrap();
        let client = Client::start(ClientConfig {
            state_folder: folder.path().join("link"),
            key_store: KeyStore::File,
            name: "Aning's phone".into(),
            relays: RelayMode::Disabled,
        })
        .await
        .unwrap();
        let host = client.pair(code).await.ok()?.id;
        Some(Self {
            client,
            host,
            _folder: folder,
        })
    }

    async fn send(&self, method: Method, path: &str) -> Response<Body> {
        self.send_body(method, path, String::new()).await
    }

    async fn send_body(&self, method: Method, path: &str, body: String) -> Response<Body> {
        let request = Request::builder().method(method).uri(path);
        let request = request.body(body).unwrap();
        let answer = self.client.fetch(self.host, request);
        timeout(PATIENCE, answer).await.unwrap().unwrap()
    }

    /// What the host has at a path.
    pub async fn get(&self, path: &str) -> Value {
        let answer = self.send(Method::GET, path).await;
        assert_eq!(answer.status(), StatusCode::OK, "{path}");
        whole(answer).await
    }

    /// The status and the name of the error that a request gets.
    async fn refused(&self, method: Method, path: &str) -> (u16, String) {
        let answer = self.send(method, path).await;
        let status = answer.status().as_u16();
        let error = &whole(answer).await["error"];
        assert!(error["message"].is_string(), "{error}");
        (status, error["name"].as_str().unwrap().into())
    }

    pub async fn refused_get(&self, path: &str) -> (u16, String) {
        self.refused(Method::GET, path).await
    }

    async fn sync(&self) -> Sync {
        let answer = self.send(Method::GET, "/sync").await;
        assert_eq!(answer.status(), StatusCode::OK);
        Sync {
            body: answer.into_body(),
            read: Vec::new(),
        }
    }
}

async fn whole(answer: Response<Body>) -> Value {
    let body = timeout(PATIENCE, answer.into_body().bytes()).await;
    serde_json::from_slice(&body.unwrap().unwrap()).unwrap()
}

struct Sync {
    body: Body,
    /// Read, and not yet given: a line comes in pieces, or several at once.
    read: Vec<u8>,
}

impl Sync {
    /// The next frame, or `None` when the host has ended the answer.
    async fn next(&mut self) -> Option<Value> {
        loop {
            if let Some(end) = self.read.iter().position(|&byte| byte == b'\n') {
                let line: Vec<u8> = self.read.drain(..=end).collect();
                return Some(serde_json::from_slice(&line).unwrap());
            }
            let chunk = timeout(PATIENCE, self.body.chunk()).await;
            let chunk = chunk.expect("nothing came").unwrap();
            self.read.extend_from_slice(&chunk?);
        }
    }
}

/// A phone that is paired with this host.
pub async fn paired(host: &Host) -> Phone {
    let code = host.create_code(Duration::from_secs(60)).await;
    Phone::pair(code.text()).await
}

#[tokio::test]
async fn a_device_reads_spaces_and_tasks_and_hears_of_changes() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", "Packing list", "Write it") },
            { "after": "Socks", "answer": say("It is ready") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": say("Socks") }] },
    ]))
    .await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let (dsh, _events) = lab.connect().await;
    let space = lab.default_space(&dsh).await;

    let mut changes = phone.sync().await;
    let first = changes.next().await.unwrap();
    let versions = json!({ "dsh": DSH_VERSION, "a2a": A2A_VERSION });
    assert_eq!(first, json!({ "versions": versions }));

    let listed = phone.get("/spaces").await;
    let listed: ListSpacesResponse = serde_json::from_value(listed).unwrap();
    assert_eq!(listed.spaces[0].id, "default");

    space.say(&dsh, "A packing list, please").await;
    let task = loop {
        let change = changes.next().await.expect("Sync ended");
        let frame: SyncFrame = serde_json::from_value(change).unwrap();
        let Some(Payload::A2a(event)) = frame.payload else {
            continue;
        };
        let Some(stream_response::Payload::Task(task)) = event.payload else {
            continue;
        };
        if state(&task) == TaskState::Completed {
            break task;
        }
    };
    assert_eq!(details(&task).title, "Packing list");

    let list = async |query: &str| -> ListTasksResponse {
        serde_json::from_value(phone.get(&format!("/tasks?{query}")).await).unwrap()
    };
    let listed = list("pageSize=10&status=TASK_STATE_COMPLETED&includeArtifacts=true").await;
    assert!(listed.tasks.iter().any(|listed| listed.id == task.id));
    // A time has characters that an address can't.
    let later = list("statusTimestampAfter=2100-01-01T00%3A00%3A00Z").await;
    assert_eq!(later.tasks, []);

    let read = phone
        .get(&format!("/tasks/{}?historyLength=0", task.id))
        .await;
    assert_eq!(read["id"], task.id);
    assert_eq!(phone.get("/deliverables?spaceId=default").await, json!({}));
    dsh.stop().await;
    host.stop().await;
}

#[tokio::test]
async fn a_device_speaks_in_a_space_and_hears_the_answer() {
    let lab = Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "answer": say("Take an umbrella") },
    ] }]))
    .await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let mut changes = phone.sync().await;
    changes.next().await.unwrap();

    let message = json!({
        "messageId": "ask", "contextId": "default", "role": "ROLE_USER", "parts": [{ "text": "Will it rain?" }],
    });
    let body = json!({ "message": message }).to_string();
    let answer = phone
        .send_body(Method::POST, "/message:send", body.clone())
        .await;
    assert_eq!(answer.status(), StatusCode::OK);
    assert_eq!(whole(answer).await, json!({}));
    let mut said = String::new();
    loop {
        let change = changes.next().await.expect("Sync ended");
        if let Some(more) = change["activity"]["saying"].as_str() {
            said += more;
        }
        if change["activity"]["idle"].is_object() {
            break;
        }
    }
    assert_eq!(said, "Take an umbrella");

    // The same from this computer, where no link is in between.
    let request = json!({ "spaceId": "default" });
    let here = host.call("ListSpaceTimeline", request).await.unwrap();
    assert_eq!(phone.get("/spaces/default/timeline").await, here);
    let latest = phone.get("/spaces/default/timeline?pageSize=1").await;
    assert_eq!(latest["messages"][0], here["messages"][1]);
    let token = latest["nextPageToken"].as_str().unwrap();
    let earlier = format!("/spaces/default/timeline?pageToken={token}");
    assert_eq!(
        phone.get(&earlier).await,
        json!({ "messages": [here["messages"][0]] })
    );
    host.stop().await;
}

#[tokio::test]
async fn a_device_decides_and_the_others_see_it() {
    let question = json!({ "questions": [{
        "id": "day", "question": "Which day?", "options": [{ "label": "Saturday" }, { "label": "Monday" }],
    }] });
    let lab = Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "answer": call("ask_user_question", question) },
        { "after": "Saturday", "answer": say("Saturday it is") },
    ] }]))
    .await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let mut here = host.sync().await.unwrap();
    let message = json!({
        "messageId": "ask", "contextId": "default", "role": "ROLE_USER", "parts": [{ "text": "Open the shop" }],
    });
    let request = json!({ "message": message });
    host.call("SendMessage", request).await.unwrap();
    until(&mut here, "Open the shop", TaskState::InputRequired).await;

    let waiting = phone.get("/tasks?status=TASK_STATE_INPUT_REQUIRED").await;
    let waiting: ListTasksResponse = serde_json::from_value(waiting).unwrap();
    let task = &waiting.tasks[0];
    let (asked, words) = &decisions(task)[0];
    assert_eq!(words, "Which day?");
    let answer = json!({ "decisionId": asked.id, "selected": ["Saturday"] });
    let body = reply(task, &[(answer, "")]).to_string();
    let first = phone
        .send_body(Method::POST, "/message:send", body.clone())
        .await;
    assert_eq!(first.status(), StatusCode::OK);
    until(&mut here, "Open the shop", TaskState::Completed).await;

    let second = phone.send_body(Method::POST, "/message:send", body).await;
    assert_eq!(second.status(), StatusCode::CONFLICT);
    assert_eq!(whole(second).await["error"]["name"], "dshNotWaitingError");
    host.stop().await;
}

#[tokio::test]
async fn a_device_stops_a_task_and_sees_what_was_done() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [{ "answer": hand("writer-1", "Invitation", "Invite them") }] },
        { "who": "You are the Writer", "steps": [{ "answer": { "sequence": ["stall"] } }] },
    ]))
    .await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let (dsh, _events) = lab.connect().await;
    let mut frames = host.sync().await.unwrap();
    lab.default_space(&dsh).await.say(&dsh, "Invite them").await;
    let (_, task) = until(&mut frames, "Invitation", TaskState::Working).await;

    let path = format!("/tasks/{}", task.id);
    let stop = format!("{path}:cancel");
    let stopped = phone.send(Method::POST, &stop).await;
    assert_eq!(stopped.status(), StatusCode::OK);
    let stopped = whole(stopped).await;
    assert_eq!(stopped["status"]["state"], "TASK_STATE_CANCELED");
    assert_eq!(phone.get(&path).await, stopped);
    let again = phone.refused(Method::POST, &stop).await;
    assert_eq!(again, (409, "TaskNotCancelableError".into()));
    let other = phone.refused(Method::POST, &format!("{path}:delete")).await;
    assert_eq!(other, (404, "MethodNotFoundError".into()));

    let request = json!({ "spaceId": "default" });
    let here = host.call("ListSpaceActivity", request).await.unwrap();
    assert_eq!(phone.get("/spaces/default/activity").await, here);
    let latest = phone.get("/spaces/default/activity?pageSize=1").await;
    assert_eq!(latest["steps"][0], here["steps"][0]);
    let handed = here["steps"].as_array().unwrap().last().unwrap();
    assert_eq!(handed["kind"], "KIND_HANDED_WORK");
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_looks_after_what_is_remembered() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;

    let body = json!({ "card": "bot/writer", "text": "Short letters go down well" }).to_string();
    let kept = phone.send_body(Method::POST, "/memory", body).await;
    let kept = whole(kept).await;
    let there = json!({ "memories": [kept] });
    assert_eq!(phone.get("/memory").await, there);
    assert_eq!(phone.get("/memory?card=bot/writer").await, there);

    let body = json!({ "card": "bot/writer", "entryIds": [kept["entries"][0]["id"]] }).to_string();
    let left = phone.send_body(Method::POST, "/memory:delete", body).await;
    assert_eq!(whole(left).await, json!({ "card": "bot/writer" }));
    assert_eq!(phone.get("/memory").await, json!({}));
    host.stop().await;
}

#[tokio::test]
async fn a_device_changes_what_is_in_a_space_but_runs_no_program() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let (dsh, _events) = lab.connect().await;
    let mut space = lab.space_of(&dsh, "general").await;
    space.say(&dsh, "The shop").await;
    space.turn().await;
    let at = format!("/spaces/{}", space.id);

    let skill = json!({ "title": "Greeting", "description": "How to greet", "instructions": "Say good morning" });
    let body = json!({ "skill": skill }).to_string();
    let saved = phone
        .send_body(Method::POST, &format!("{at}/skills"), body)
        .await;
    assert_eq!(saved.status(), StatusCode::OK);
    let there = phone.get(&format!("{at}/contents")).await;
    assert_eq!(whole(saved).await, there);
    assert_eq!(there["skills"][0]["id"], "greeting");
    let removed = phone
        .send(Method::DELETE, &format!("{at}/skills/greeting"))
        .await;
    assert_eq!(whole(removed).await, json!({ "spaceId": space.id }));

    for (field, status, name) in [
        ("commandLine", 403, "dshOnlyHereError"),
        ("command_line", 403, "dshOnlyHereError"),
        // Nobody answers there.
        ("url", 422, "dshServerFailedError"),
    ] {
        let mut request = json!({ "title": "Mine" });
        request[field] = json!("http://127.0.0.1:9/mcp");
        let answer = phone
            .send_body(
                Method::POST,
                &format!("{at}/mcpServers"),
                request.to_string(),
            )
            .await;
        assert_eq!(answer.status().as_u16(), status, "{field}");
        assert_eq!(whole(answer).await["error"]["name"], name);
    }
    let gone = phone
        .send(Method::DELETE, &format!("{at}/mcpServers/none"))
        .await;
    assert_eq!(gone.status(), StatusCode::OK);
    dsh.stop().await;
    host.stop().await;
}

#[tokio::test]
async fn a_device_makes_a_space_in_no_folder_but_those_that_others_have() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the General Bot", "steps": [{ "answer": say("Good morning") }] },
        { "who": "You are the Writer", "steps": [
            { "after": "Write the sign", "answer": say("Which opening hours?") },
            { "after": "From ten", "answer": say("Open from ten") },
        ] },
    ]))
    .await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let (dsh, _events) = lab.connect().await;
    let mut first = lab.space(&dsh, &[]).await;
    first.say(&dsh, "The shop").await;
    first.turn().await;

    // Where the folder is, the phone isn't told, and can't say either.
    let listed = phone.get("/spaces").await;
    let folder = &listed["spaces"][1]["folders"][0];
    assert_eq!(folder["title"], "work");
    assert!(!listed.to_string().contains(lab.work().to_str().unwrap()));
    let asked = |folders: Value| {
        let request = json!({
            "title": "The sign", "purpose": "Write the sign", "leadBotId": "writer",
            "memberBotIds": ["researcher"], "folders": folders,
        });
        request.to_string()
    };
    for (folders, status, name) in [
        (json!([{ "path": lab.work() }]), 403, "dshOnlyHereError"),
        (
            json!([{ "id": folder["id"] }, { "path": "/etc" }]),
            403,
            "dshOnlyHereError",
        ),
        (json!([{ "id": "another" }]), 400, "InvalidParamsError"),
    ] {
        let answer = phone
            .send_body(Method::POST, "/spaces", asked(folders))
            .await;
        assert_eq!(answer.status().as_u16(), status);
        assert_eq!(whole(answer).await["error"]["name"], name);
    }

    let body = asked(json!([{ "id": folder["id"] }]));
    let made = phone.send_body(Method::POST, "/spaces", body).await;
    assert_eq!(made.status(), StatusCode::OK);
    let made = whole(made).await;
    assert_eq!(made["folders"], json!([folder]));
    assert_eq!(made["memberBotIds"], json!(["researcher"]));
    assert_eq!(phone.get("/spaces").await["spaces"][1], made);

    // It speaks there, and has its settings.
    let id = made["id"].as_str().unwrap();
    let mut space = Session::follow(&dsh, id).await;
    let asks = "Which opening hours?".to_owned();
    if !texts(&space.history, "assistant/message").contains(&asks) {
        assert!(texts(&space.turn().await, "assistant/message").contains(&asks));
    }
    let message = json!({ "message": {
        "messageId": "one", "contextId": id, "role": "ROLE_USER", "parts": [{ "text": "From ten" }],
    } });
    let sent = phone
        .send_body(Method::POST, "/message:send", message.to_string())
        .await;
    assert_eq!(sent.status(), StatusCode::OK);
    while !texts(&space.turn().await, "assistant/message").contains(&"Open from ten".into()) {}
    let contents = phone.get(&format!("/spaces/{id}/contents")).await;
    assert_eq!(contents, json!({ "spaceId": id }));

    // It changes one too, and again in no folder that it names.
    let at = format!("/spaces/{id}");
    let change = async |method: Method, path: String, body: Value| {
        let answer = phone.send_body(method, &path, body.to_string()).await;
        (answer.status().as_u16(), whole(answer).await)
    };
    let elsewhere = json!({ "folders": { "folders": [{ "path": lab.work() }] } });
    let (status, refused) = change(Method::PATCH, at.clone(), elsewhere).await;
    assert_eq!(status, 403);
    assert_eq!(refused["error"]["name"], "dshOnlyHereError");
    let (_, renamed) = change(
        Method::PATCH,
        at.clone(),
        json!({ "title": "The big sign", "folders": {} }),
    )
    .await;
    assert_eq!(renamed["title"], "The big sign");
    assert_eq!(renamed["folders"], Value::Null);
    let general = json!({ "botId": "general" });
    let (_, joined) = change(Method::POST, format!("{at}/members"), general).await;
    assert_eq!(joined["memberBotIds"], json!(["researcher", "general"]));
    let gone = phone
        .send(Method::DELETE, &format!("{at}/members/researcher"))
        .await;
    assert_eq!(whole(gone).await["memberBotIds"], json!(["general"]));
    let (_, away) = change(Method::PATCH, at, json!({ "archived": true })).await;
    assert_eq!(away["archived"], true);
    dsh.stop().await;
    host.stop().await;
}

#[tokio::test]
async fn a_device_is_told_what_is_wrong_with_a_request() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    for (method, path, status, name) in [
        // dsh has it, and an app can't reach it.
        (Method::GET, "/session/list", 404, "MethodNotFoundError"),
        (
            Method::GET,
            "/tasks/../session/list",
            404,
            "MethodNotFoundError",
        ),
        (Method::POST, "/tasks", 404, "MethodNotFoundError"),
        // Neither has a body that says what to send.
        (Method::GET, "/message:send", 404, "MethodNotFoundError"),
        (Method::POST, "/message:send", 400, "InvalidParamsError"),
        (
            Method::GET,
            "/spaces/none/timeline",
            400,
            "InvalidParamsError",
        ),
        (Method::GET, "/tasks/none", 404, "TaskNotFoundError"),
        (
            Method::GET,
            "/tasks?pageSize=many",
            400,
            "InvalidParamsError",
        ),
        (
            Method::GET,
            "/tasks?includeArtifacts=maybe",
            400,
            "InvalidParamsError",
        ),
    ] {
        assert_eq!(
            phone.refused(method, path).await,
            (status, name.into()),
            "{path}"
        );
    }
    host.stop().await;
}

#[tokio::test]
async fn a_device_hears_that_dsh_is_gone() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut running = lab.start().await;
    lab.connect().await.0.stop().await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;

    let mut changes = phone.sync().await;
    changes.next().await.unwrap();
    running.kill().await.unwrap();
    // The answer ends, and the next one says why.
    while changes.next().await.is_some() {}
    for path in ["/sync", "/spaces"] {
        let refused = phone.refused(Method::GET, path).await;
        assert_eq!(refused, (503, "dshOfflineError".into()), "{path}");
    }
    host.stop().await;
}

#[tokio::test]
async fn a_device_hears_that_the_plugin_is_missing() {
    let lab = Lab::new(&["--sequence", "success"]).await.without_plugin();
    lab.install_pnpm();
    let host = lab.host().await;
    stands(&host, |status| *status == Status::NoPlugin).await;
    let refused = paired(&host).await.refused(Method::GET, "/sync").await;
    assert_eq!(refused, (503, "dshNoPluginError".into()));
    host.stop().await;
}

#[tokio::test]
async fn a_device_looks_after_the_schedules() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;

    let request = json!({
        "spaceId": "default", "title": "News", "instruction": "Tell me the news",
        "timing": { "repeat": "REPEAT_MONTHLY", "time": "08:00", "dayOfMonth": 31, "timeZone": "Europe/Vienna" },
    });
    let made = phone
        .send_body(Method::POST, "/schedules", request.to_string())
        .await;
    let made = whole(made).await;
    assert_eq!(made["timing"], request["timing"]);
    assert_eq!(
        phone.get("/schedules").await,
        json!({ "schedules": [made] })
    );

    let path = format!("/schedules/{}", made["id"].as_str().unwrap());
    let pause = json!({ "paused": true }).to_string();
    let paused = phone.send_body(Method::PATCH, &path, pause).await;
    assert_eq!(whole(paused).await["state"], "STATE_PAUSED");
    let run = phone.send(Method::POST, &format!("{path}/runs")).await;
    assert!(whole(run).await["lastAt"].is_string());
    let deleted = phone.send(Method::DELETE, &path).await;
    assert_eq!(deleted.status(), StatusCode::OK);
    assert_eq!(phone.get("/schedules").await, json!({}));
}
