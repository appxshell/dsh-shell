//! What a paired device gets from the server over link: the methods, `Sync`, and what it hears when something is wrong.

use crate::{
    lab::{Lab, PATIENCE},
    protocol::{call, details, say, state},
};
use dsh_protocol::{
    A2A_VERSION, DSH_VERSION, LINK_PROTOCOL,
    a2a::{ListTasksResponse, TaskState, stream_response},
    dsh::{ListSpacesResponse, SyncFrame, sync_frame::Payload},
};
use dsh_shell_server::{
    dsh::Dsh,
    link::{self, LinkOptions},
    session,
};
use link_core::{
    Client, ClientConfig, Host, KeyStore, PairingLink,
    iroh::{EndpointId, RelayMode},
};
use serde_json::{Value, json};
use std::{future::Future, time::Duration};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, BufReader, Lines},
    time::timeout,
};

/// A device that has paired with a server.
pub struct Phone {
    client: Client,
    server: EndpointId,
    _folder: TempDir,
}

impl Phone {
    pub async fn pair(link: &str) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let client = Client::start(ClientConfig {
            state_folder: folder.path().join("link"),
            key_store: KeyStore::File,
            name: "Aning's phone".into(),
            relays: RelayMode::Disabled,
            discovery: None,
        })
        .await
        .unwrap();
        let link: PairingLink = link.parse().unwrap();
        let server = client.pair(&link).await.unwrap().id;
        Self {
            client,
            server,
            _folder: folder,
        }
    }

    async fn send(&self, message: &str) -> Value {
        let protocol = LINK_PROTOCOL.as_bytes();
        let answer = self
            .client
            .request(self.server, protocol, message.as_bytes());
        let answer = timeout(PATIENCE, answer).await.unwrap().unwrap();
        serde_json::from_slice(&answer).unwrap()
    }

    pub async fn call(&self, method: &str, request: Value) -> Value {
        self.send(&json!({ "method": method, "request": request }).to_string())
            .await
    }

    async fn sync(&self) -> Sync {
        let opened = self.client.open(self.server, LINK_PROTOCOL.as_bytes());
        let (mut send, receive) = opened.await.unwrap();
        send.write_all(br#"{"method":"Sync"}"#).await.unwrap();
        send.finish().unwrap();
        Sync(BufReader::new(receive).lines())
    }
}

struct Sync<Stream = link_core::iroh::endpoint::RecvStream>(Lines<BufReader<Stream>>);

impl Sync {
    /// The next answer, or `None` when the server has ended the stream.
    async fn next(&mut self) -> Option<Value> {
        let line = timeout(PATIENCE, self.0.next_line()).await;
        let line = line.expect("nothing came").unwrap()?;
        Some(serde_json::from_str(&line).unwrap())
    }
}

/// Runs `scenario` with a phone that is paired with a server on this dsh.
async fn paired<Scenario: Future<Output = ()>>(
    dsh: &Dsh,
    scenario: impl FnOnce(Phone) -> Scenario,
) {
    let folder = tempfile::tempdir().unwrap();
    let options = LinkOptions {
        state_folder: folder.path().join("link"),
        name: "Home computer".into(),
        relays: Vec::new(),
    };
    let host: Host = link::start(options).await.unwrap();
    let run = async {
        let invitation = host.invite(Duration::from_secs(60)).await;
        scenario(Phone::pair(invitation.link()).await).await;
    };
    tokio::select! {
        () = session::serve(&host, dsh) => panic!("the server let go of its devices"),
        () = run => {}
    }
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
    let space = lab.default_space(&dsh).await;

    paired(&dsh, async |phone| {
        let mut changes = phone.sync().await;
        let first = changes.next().await.unwrap();
        let versions = json!({ "dsh": DSH_VERSION, "a2a": A2A_VERSION });
        assert_eq!(first, json!({ "result": { "versions": versions } }));

        let mut listed = phone.call("ListSpaces", json!({})).await;
        let listed: ListSpacesResponse = serde_json::from_value(listed["result"].take()).unwrap();
        assert_eq!(listed.spaces[0].id, "default");

        space.say(&dsh, "A packing list, please").await;
        let task = loop {
            let mut change = changes.next().await.expect("Sync ended");
            let frame: SyncFrame = serde_json::from_value(change["result"].take()).unwrap();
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

        let mut listed = phone.call("ListTasks", json!({ "pageSize": 10 })).await;
        let listed: ListTasksResponse = serde_json::from_value(listed["result"].take()).unwrap();
        assert!(listed.tasks.iter().any(|listed| listed.id == task.id));
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_is_told_what_is_wrong_with_a_call() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    paired(&dsh, async |phone| {
        let name = |answer: Value| answer["error"]["name"].as_str().unwrap().to_owned();
        // dsh has it, and an app may not call it.
        let refused = phone.call("session/list", json!({})).await;
        assert_eq!(name(refused), "MethodNotFoundError");
        let missing = phone.call("GetTask", json!({ "id": "none" })).await;
        assert_eq!(name(missing), "TaskNotFoundError");
        let wrong = phone.call("ListTasks", json!({ "pageSize": "many" })).await;
        assert_eq!(name(wrong), "InvalidParamsError");
        assert_eq!(name(phone.send("hello").await), "InvalidRequestError");
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_hears_that_dsh_is_gone() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut running = lab.start().await;
    let (dsh, _events) = lab.connect().await;
    paired(&dsh, async |phone| {
        let mut changes = phone.sync().await;
        changes.next().await.unwrap();
        running.kill().await.unwrap();
        let last = loop {
            let change = changes.next().await.expect("Sync ended without a word");
            if change["error"].is_object() {
                break change;
            }
        };
        assert_eq!(last["error"]["name"], "dshOfflineError");
        assert_eq!(changes.next().await, None);
        let refused = phone.call("ListSpaces", json!({})).await;
        assert_eq!(refused["error"]["name"], "dshOfflineError");
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_hears_that_the_plugin_is_missing() {
    let lab = Lab::new(&["--sequence", "success"]).await.without_plugin();
    let (dsh, _events) = lab.hold().await;
    paired(&dsh, async |phone| {
        let refused = phone.sync().await.next().await.unwrap();
        assert_eq!(refused["error"]["name"], "dshNoPluginError");
    })
    .await;
    dsh.stop().await;
}
