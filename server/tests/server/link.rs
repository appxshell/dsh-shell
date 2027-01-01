//! What a paired device gets from the server over link: the protocol's paths, and what it hears when something is wrong.

use crate::{
    lab::{Lab, PATIENCE},
    protocol::{call, details, say, state},
};
use dsh_protocol::{
    A2A_VERSION, DSH_VERSION,
    a2a::{ListTasksResponse, TaskState, stream_response},
    dsh::{ListSpacesResponse, SyncFrame, sync_frame::Payload},
};
use dsh_shell_server::{
    dsh::Dsh,
    link::{self, LinkOptions},
    session,
};
use serde_json::{Value, json};
use std::{future::Future, sync::Arc, time::Duration};
use tempfile::TempDir;
use tokio::time::timeout;
use xshell_link_rust::{
    Body, Client, ClientConfig, Host, KeyStore,
    http::{Method, Request, Response, StatusCode},
    iroh::{EndpointId, RelayMode},
};

/// A device that has paired with a server.
pub struct Phone {
    client: Client,
    server: EndpointId,
    _folder: TempDir,
}

impl Phone {
    pub async fn pair(code: &str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let client = Client::start(ClientConfig {
            state_folder: folder.path().join("link"),
            key_store: KeyStore::File,
            name: "Aning's phone".into(),
            relays: RelayMode::Disabled,
        })
        .await
        .unwrap();
        let server = client.pair(code).await.unwrap().id;
        Self {
            client,
            server,
            _folder: folder,
        }
    }

    async fn send(&self, method: Method, path: &str) -> Response<Body> {
        let request = Request::builder().method(method).uri(path);
        let request = request.body(String::new()).unwrap();
        let answer = self.client.fetch(self.server, request);
        timeout(PATIENCE, answer).await.unwrap().unwrap()
    }

    /// What the server has at a path.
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
    /// The next frame, or `None` when the server has ended the answer.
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

/// Runs `scenario` with a phone that is paired with a server on this dsh.
async fn paired<Scenario: Future<Output = ()>>(
    dsh: &Arc<Dsh>,
    scenario: impl FnOnce(Phone) -> Scenario,
) {
    let folder = tempfile::tempdir().unwrap();
    let options = LinkOptions {
        state_folder: folder.path().join("link"),
        name: "Home computer".into(),
        relays: Vec::new(),
    };
    let host: Host = link::start(options).await.unwrap();
    host.serve(session::service(Arc::clone(dsh)));
    let code = host.create_code(Duration::from_secs(60)).await;
    scenario(Phone::pair(code.text()).await).await;
    host.stop().await;
}

#[tokio::test]
async fn a_device_reads_spaces_and_tasks_and_hears_of_changes() {
    let dispatch = json!({ "bot": "writer", "title": "Packing list", "instructions": "Write it" });
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": call("dispatch_bot", dispatch) },
            { "after": "Socks", "answer": say("It is ready") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": say("Socks") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let dsh = Arc::new(dsh);
    let space = lab.default_space(&dsh).await;

    paired(&dsh, async |phone| {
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
                panic!("{event:?}");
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
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_is_told_what_is_wrong_with_a_request() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    let dsh = Arc::new(dsh);
    paired(&dsh, async |phone| {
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
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_hears_that_dsh_is_gone() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut running = lab.start().await;
    let (dsh, _events) = lab.connect().await;
    let dsh = Arc::new(dsh);
    paired(&dsh, async |phone| {
        let mut changes = phone.sync().await;
        changes.next().await.unwrap();
        running.kill().await.unwrap();
        // The answer ends, and the next one says why.
        while changes.next().await.is_some() {}
        for path in ["/sync", "/spaces"] {
            let refused = phone.refused(Method::GET, path).await;
            assert_eq!(refused, (503, "dshOfflineError".into()), "{path}");
        }
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_hears_that_the_plugin_is_missing() {
    let lab = Lab::new(&["--sequence", "success"]).await.without_plugin();
    let (dsh, _events) = lab.hold().await;
    let dsh = Arc::new(dsh);
    paired(&dsh, async |phone| {
        let refused = phone.refused(Method::GET, "/sync").await;
        assert_eq!(refused, (503, "dshNoPluginError".into()));
    })
    .await;
    dsh.stop().await;
}
