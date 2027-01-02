//! What an app reads through the DSH protocol: Spaces, tasks, what the person has to decide and what was handed to them.
//! In a real dsh with our plugin, each agent on a script of its own.

use std::fs;

use crate::lab::{Lab, PATIENCE, Session};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service::{self, CallError},
};
use dsh_protocol::{
    a2a::{
        Artifact, ListTasksResponse, Message, Part, Task, TaskState, part::Content, stream_response,
    },
    dsh::{
        Decision, Deliverable, ListDeliverablesResponse, ListSpacesResponse, Space, SyncFrame,
        TaskDetails, decision, sync_frame::Payload,
    },
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::time::timeout;

pub fn call(tool: &str, arguments: Value) -> Value {
    json!({ "sequence": ["tool_call_success"], "toolName": tool, "toolArguments": arguments.to_string() })
}

pub fn say(text: &str) -> Value {
    json!({ "sequence": ["success"], "successText": text })
}

/// The SuperAgent hands work to a Bot, whose `name` is the Bot's and a number.
pub fn hand(name: &str, title: &str, prompt: &str) -> Value {
    let (bot, _) = name.split_once('-').unwrap();
    call(
        "subagent",
        json!({
            "description": title, "prompt": prompt,
            "name": name, "agent_preset": format!("dsh-shell-bot-{bot}"),
        }),
    )
}

pub async fn read<Response: DeserializeOwned>(dsh: &Dsh, method: &str, request: Value) -> Response {
    serde_json::from_value(service::call(dsh, method, request).await.unwrap()).unwrap()
}

pub async fn spaces(dsh: &Dsh) -> Vec<Space> {
    let listed: ListSpacesResponse = read(dsh, "ListSpaces", json!({})).await;
    listed.spaces
}

/// Every task with all there is of it, the last changed first.
pub async fn tasks(dsh: &Dsh) -> Vec<Task> {
    let listed: ListTasksResponse =
        read(dsh, "ListTasks", json!({ "includeArtifacts": true })).await;
    listed.tasks
}

async fn deliverables(dsh: &Dsh) -> Vec<Artifact> {
    let listed: ListDeliverablesResponse = read(dsh, "ListDeliverables", json!({})).await;
    listed.deliverables
}

/// What DSH adds to one of A2A's messages.
pub fn added<Extension: DeserializeOwned>(
    metadata: Option<&pbjson_types::Struct>,
    name: &str,
) -> Extension {
    let metadata = serde_json::to_value(metadata.unwrap()).unwrap();
    let mut extension = metadata[name].clone();
    // A `Struct` knows only floating numbers, and serde takes none of those for an integer.
    for field in extension.as_object_mut().unwrap().values_mut() {
        if let Some(number) = field.as_f64() {
            *field = json!(number as i64);
        }
    }
    serde_json::from_value(extension).unwrap()
}

pub fn details(task: &Task) -> TaskDetails {
    added(task.metadata.as_ref(), "dsh.task")
}

pub fn state(task: &Task) -> TaskState {
    task.status.as_ref().unwrap().state()
}

pub fn text(part: &Part) -> &str {
    match &part.content {
        Some(Content::Text(text)) => text,
        other => panic!("{other:?}"),
    }
}

/// Reads on until a task is in this state, and returns every state it was in on the way.
pub async fn until(
    frames: &mut Subscription,
    title: &str,
    ended: TaskState,
) -> (Vec<TaskState>, Task) {
    let found = async {
        let mut states = Vec::new();
        loop {
            let frame = frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            let Some(Payload::A2a(event)) = frame.payload else {
                continue;
            };
            let Some(stream_response::Payload::Task(task)) = event.payload else {
                continue;
            };
            if details(&task).title != title {
                continue;
            }
            let now = state(&task);
            if states.last() != Some(&now) {
                states.push(now);
            }
            if now == ended {
                return (states, task);
            }
        }
    };
    timeout(PATIENCE, found)
        .await
        .expect("the task never got there")
}

/// Whether a message only stands for a task, or tells what passed between a lead and its members. Neither was said.
pub fn is_work(message: &Message) -> bool {
    let metadata = serde_json::to_value(&message.metadata).unwrap();
    message.parts.is_empty() || metadata["dsh.handoff"].is_object()
}

/// Reads the stream until something is said on it that is what is looked for.
pub async fn heard(frames: &mut Subscription, is: impl Fn(&Message) -> bool) -> Message {
    let found = async {
        loop {
            let frame = frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            if let Some(Payload::A2a(event)) = frame.payload
                && let Some(stream_response::Payload::Message(message)) = event.payload
                && !is_work(&message)
                && is(&message)
            {
                return message;
            }
        }
    };
    timeout(PATIENCE, found)
        .await
        .expect("the message never came")
}

#[tokio::test]
async fn the_default_space_is_there_from_the_start() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut before = None;
    for _ in 0..2 {
        let (dsh, _events) = lab.hold().await;
        let default = Space {
            id: "default".into(),
            ..Space::default()
        };
        assert_eq!(spaces(&dsh).await, [default]);
        let session = lab.default_space(&dsh).await.id;
        // The next start finds the one that is there.
        assert_eq!(*before.get_or_insert(session.clone()), session);
        dsh.stop().await;
    }
}

#[tokio::test]
async fn work_handed_to_a_bot_is_told_as_it_goes() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", "Invitation", "Invite the neighbours") },
            { "after": "Dear neighbours", "answer": say("It is ready") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": say("Dear neighbours") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.default_space(&dsh).await;
    space.say(&dsh, "Invite the neighbours").await;

    let (states, task) = until(&mut frames, "Invitation", TaskState::Completed).await;
    assert_eq!(states, [TaskState::Working, TaskState::Completed]);
    assert_eq!(task.context_id, "default");
    assert_eq!(details(&task).bot_id, "writer");
    assert_eq!(text(&task.artifacts[0].parts[0]), "Dear neighbours");
    // The SuperAgent answered by itself for the rest: that is no task of its own.
    assert_eq!(tasks(&dsh).await, std::slice::from_ref(&task));
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    assert_eq!(tasks(&dsh).await, std::slice::from_ref(&task));
    let same: Task = read(&dsh, "GetTask", json!({ "id": task.id })).await;
    assert_eq!(same, task);
    let elsewhere: ListTasksResponse =
        read(&dsh, "ListTasks", json!({ "contextId": "another" })).await;
    assert_eq!(elsewhere.total_size, 0);
    dsh.stop().await;
}

/// A Bot that never finishes: one that the SuperAgent handed work to, and one that is a member of a Space.
async fn lab_with_endless_work() -> Lab {
    let member = json!({
        "description": "Invitation", "prompt": "Invitation", "name": "writer", "agent_preset": "dsh-shell-bot-writer",
    });
    Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [{ "answer": hand("writer-1", "Invitation", "Invite the neighbours") }] },
        { "who": "You lead a Space", "steps": [{ "answer": call("subagent", member) }] },
        { "who": "You are the Writer", "steps": [
            { "answer": { "sequence": ["stall"] } },
            { "answer": { "sequence": ["stall"] } },
        ] },
    ]))
    .await
}

/// Gets both going, and returns once both are known to be under way.
async fn begin_endless_work(lab: &Lab, dsh: &Dsh) {
    let mut frames = service::sync(dsh).await.unwrap();
    lab.default_space(dsh).await.say(dsh, "Invite").await;
    until(&mut frames, "Invitation", TaskState::Working).await;
    lab.space(dsh, &[]).await.say(dsh, "Open the shop").await;
    until(&mut frames, "Open the shop", TaskState::Working).await;
}

async fn assert_both_failed(lab: &Lab) {
    let (dsh, _events) = lab.hold().await;
    let states: Vec<_> = tasks(&dsh).await.iter().map(state).collect();
    assert_eq!(states, [TaskState::Failed, TaskState::Failed]);
    dsh.stop().await;
}

#[tokio::test]
async fn work_that_dsh_stopped_in_the_middle_of_has_failed() {
    let lab = lab_with_endless_work().await;
    let (dsh, _events) = lab.hold().await;
    begin_endless_work(&lab, &dsh).await;
    dsh.stop().await;
    assert_both_failed(&lab).await;
}

#[tokio::test]
async fn work_that_dsh_was_killed_in_the_middle_of_has_failed() {
    let lab = lab_with_endless_work().await;
    let mut running = lab.start().await;
    let (dsh, _events) = lab.connect().await;
    begin_endless_work(&lab, &dsh).await;
    running.kill().await.unwrap();
    dsh.stop().await;
    assert_both_failed(&lab).await;
}

#[tokio::test]
async fn a_lead_that_asks_the_person_shows_as_a_task_that_waits() {
    let question = json!({ "questions": [{
        "id": "day", "question": "Which day?",
        "options": [{ "label": "Saturday", "description": "More people" }, { "label": "Monday" }],
    }] });
    let lab = Lab::with_scripts(&json!([
        { "who": "You lead a Space", "steps": [
            { "answer": call("ask_user_question", question) },
            { "after": "Saturday", "answer": say("Saturday it is") },
        ] },
    ]))
    .await;
    let (dsh, mut events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    let ask = "Open the shop";
    space.say(&dsh, ask).await;

    let (_, task) = until(&mut frames, ask, TaskState::InputRequired).await;
    assert_eq!(
        (task.context_id.as_str(), details(&task).bot_id.as_str()),
        (space.id.as_str(), "general")
    );
    let [part] = &task
        .status
        .as_ref()
        .unwrap()
        .message
        .as_ref()
        .unwrap()
        .parts[..]
    else {
        panic!("{task:?}");
    };
    assert_eq!(text(part), "Which day?");
    let asked: Decision = added(part.metadata.as_ref(), "dsh.decision");
    assert_eq!(asked.kind(), decision::Kind::Question);
    let options: Vec<_> = asked
        .options
        .iter()
        .map(|option| (option.label.as_str(), option.description.as_str()))
        .collect();
    assert_eq!(options, [("Saturday", "More people"), ("Monday", "")]);
    let waiting: ListTasksResponse = read(
        &dsh,
        "ListTasks",
        json!({ "status": "TASK_STATE_INPUT_REQUIRED" }),
    )
    .await;
    assert_eq!(waiting.tasks, std::slice::from_ref(&task));

    let request = events.asked().await;
    let answer = json!({ "answers": [{ "id": "day", "selected": ["Saturday"] }] });
    dsh.answer(&request.id, answer).await.unwrap();
    let (states, _) = until(&mut frames, ask, TaskState::Completed).await;
    assert_eq!(states, [TaskState::Working, TaskState::Completed]);

    let [_, space_told] = &spaces(&dsh).await[..] else {
        panic!("the Space isn't listed");
    };
    assert_eq!(space_told.id, space.id);
    assert_eq!(space_told.title, ask, "dsh names it after what was said");
    assert_eq!(space_told.lead_bot_id, "general");
    assert!(space_told.member_bot_ids.is_empty(), "nobody else is at it");
    let folders: Vec<_> = space_told
        .folders
        .iter()
        .map(|folder| &folder.title)
        .collect();
    assert_eq!(folders, ["work"]);
    let known = spaces(&dsh).await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    assert_eq!(spaces(&dsh).await, known);
    dsh.stop().await;
}

#[tokio::test]
async fn an_action_that_needs_leave_shows_as_a_task_that_waits() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You lead a Space", "steps": [
            { "answer": call("bash", json!({
                "command": "echo open > ../sign.txt", "description": "Write the sign",
                "sandbox_permissions": "danger-full-access", "justification": "The sign goes outside",
            })) },
            { "answer": say("Written") },
        ] },
    ]))
    .await
    .with_shell();
    let (dsh, mut events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    let ask = "Write the sign";
    space.say(&dsh, ask).await;

    let (_, task) = until(&mut frames, ask, TaskState::InputRequired).await;
    let part = &task.status.unwrap().message.unwrap().parts[0];
    let asked: Decision = added(part.metadata.as_ref(), "dsh.decision");
    assert_eq!(asked.kind(), decision::Kind::Approval);
    assert_eq!(asked.tool, "bash");
    assert!(text(part).contains("The sign goes outside"), "{part:?}");
    let request = events.asked().await;
    dsh.answer(&request.id, json!("rejected")).await.unwrap();
    until(&mut frames, ask, TaskState::Completed).await;
    dsh.stop().await;
}

/// Goes on until the lead has handed over this version of the invitation.
async fn handed_over(
    frames: &mut Subscription,
    space: &Session,
    dsh: &Dsh,
    ask: &str,
) -> (Task, Artifact, Deliverable) {
    space.say(dsh, ask).await;
    let (_, task) = until(frames, ask, TaskState::Completed).await;
    let artifact = task.artifacts[0].clone();
    let told = added(artifact.metadata.as_ref(), "dsh.deliverable");
    (task, artifact, told)
}

#[tokio::test]
async fn a_file_handed_over_is_kept_in_every_version() {
    // In the Space's own folder, where both work.
    let file = "invitation.md";
    let write = |content| call("write", json!({ "file_path": file, "content": content }));
    let present = call(
        "present",
        json!({ "files": [{ "path": file, "description": "For the neighbours" }] }),
    );
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", "Invitation", "Invite the neighbours") },
            { "after": "The first is written", "answer": present },
            { "answer": say("Here it is") },
            { "after": "Make it shorter", "answer": hand("writer-2", "Shorter", "Half as long") },
            { "after": "The second is written", "answer": present },
            { "answer": say("Here is the short one") },
        ] },
        { "who": "You are the Writer", "steps": [
            { "answer": write("Dear neighbours, come at ten") },
            { "answer": say("The first is written") },
            { "answer": write("Come at ten") },
            { "answer": say("The second is written") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.default_space(&dsh).await;

    let (task, first, told) = handed_over(&mut frames, &space, &dsh, "Invite the neighbours").await;
    assert_eq!(details(&task).bot_id, "", "the SuperAgent's own");
    assert_eq!(
        (first.name.as_str(), first.description.as_str()),
        ("invitation.md", "For the neighbours")
    );
    assert_eq!(
        (told.space_id.as_str(), told.task_id.as_str(), told.version),
        ("default", task.id.as_str(), 1)
    );
    assert_eq!(deliverables(&dsh).await, std::slice::from_ref(&first));

    let (_, second, told) = handed_over(&mut frames, &space, &dsh, "Make it shorter").await;
    assert_eq!((&second.artifact_id, told.version), (&first.artifact_id, 2));
    assert_eq!(
        deliverables(&dsh).await,
        std::slice::from_ref(&second),
        "one deliverable, by its latest version"
    );
    dsh.stop().await;

    let kept = lab
        .dsh_folder()
        .join("dsh-shell/deliverables")
        .join(&first.artifact_id);
    let copy =
        |version: &str| fs::read_to_string(kept.join(version).join("invitation.md")).unwrap();
    assert_eq!(copy("1"), "Dear neighbours, come at ten");
    assert_eq!(copy("2"), "Come at ten");
    let (dsh, _events) = lab.hold().await;
    assert_eq!(deliverables(&dsh).await, [second]);
    dsh.stop().await;
}

#[tokio::test]
async fn nothing_but_the_protocol_goes_through() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    for method in ["Sync", "../session/list", "session/list"] {
        let refused = service::call(&dsh, method, json!({})).await.unwrap_err();
        assert!(matches!(refused, CallError::UnknownMethod(_)), "{refused}");
    }
    let refused = service::call(&dsh, "GetTask", json!({ "id": "none" }))
        .await
        .unwrap_err();
    assert_eq!(refused.name(), "TaskNotFoundError");
    let refused = service::call(&dsh, "ListTasks", json!({ "pageSize": "many" }))
        .await
        .unwrap_err();
    assert_eq!(refused.name(), "InvalidParamsError");
    dsh.stop().await;

    let lab = lab.without_plugin();
    let (dsh, _events) = lab.hold().await;
    let missing = service::sync(&dsh).await.err().unwrap();
    assert!(matches!(missing, CallError::NoPlugin), "{missing}");
    dsh.stop().await;
}
