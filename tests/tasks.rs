//! What a person does to a task themselves: they stop it, or talk to the Bot that does it, and see what became of it. In a
//! real dsh with our plugin, each agent on a script of its own.

use crate::{
    lab::{Lab, Session},
    protocol::{added, call, details, hand, heard, read, say, state, tasks, text, until},
};
use dsh_host::{
    dsh::Dsh,
    service::{self, CallError},
};
use dsh_protocol::{
    a2a::{Message, Role, Task, TaskState},
    dsh::{
        Handoff, ListSpaceActivityResponse, ListSpaceTimelineResponse, Participant,
        participant::Kind, step,
    },
};
use serde_json::{Value, json};

const TITLE: &str = "Invitation";
const WORK: &str = "Invite the neighbours";

async fn cancel(dsh: &Dsh, task: &Task) -> Result<Task, CallError> {
    let stopped = service::call(dsh, "CancelTask", json!({ "id": task.id })).await?;
    Ok(serde_json::from_value(stopped).unwrap())
}

/// Says something to the Bot of a task, or about a task that has ended.
async fn tell(dsh: &Dsh, id: &str, about: Value, words: &str) -> Result<Value, CallError> {
    let mut message = json!({
        "messageId": id, "contextId": "default", "role": "ROLE_USER", "parts": [{ "text": words }],
    });
    let fields = message.as_object_mut().unwrap();
    fields.extend(about.as_object().unwrap().clone());
    service::call(dsh, "SendMessage", json!({ "message": message })).await
}

async fn timeline(dsh: &Dsh, space: &str) -> Vec<Message> {
    let request = json!({ "spaceId": space });
    let read: ListSpaceTimelineResponse = read(dsh, "ListSpaceTimeline", request).await;
    read.messages
}

/// Who says what in the story of a task.
fn story(task: &Task) -> Vec<(Kind, &str)> {
    let who =
        |message: &Message| added::<Participant>(message.metadata.as_ref(), "dsh.participant");
    task.history
        .iter()
        .map(|message| (who(message).kind(), text(&message.parts[0])))
        .collect()
}

/// What passes between a lead and its members is told in a line: who, to whom, what, and how it ended.
fn line(message: &Message) -> String {
    let who = |one: &Participant| match one.kind() {
        Kind::Superagent => "SuperAgent".to_owned(),
        Kind::Human => "person".into(),
        _ => one.display_name.clone(),
    };
    if message.parts.is_empty() {
        return format!("task {}", message.task_id);
    }
    let from: Participant = added(message.metadata.as_ref(), "dsh.participant");
    let metadata = serde_json::to_value(&message.metadata).unwrap();
    let said = text(&message.parts[0]);
    if !metadata["dsh.handoff"].is_object() {
        return format!("{}: {said}", who(&from));
    }
    let handoff: Handoff = added(message.metadata.as_ref(), "dsh.handoff");
    let to = who(handoff.to.as_ref().unwrap());
    let how = match handoff.outcome() {
        TaskState::Unspecified => handoff.title,
        ended => ended.as_str_name().to_owned(),
    };
    format!("{} > {to} ({how}): {said}", who(&from))
}

#[tokio::test]
async fn work_of_a_bot_stops_and_its_lead_is_told() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", TITLE, WORK) },
            { "answer": say("The Writer is on it") },
            { "after": "The user stopped this subagent", "answer": say("It is stopped") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": { "sequence": ["stall"] } }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.default_space(&dsh).await;
    space.say(&dsh, WORK).await;
    let (_, task) = until(&mut frames, TITLE, TaskState::Working).await;
    heard(&mut frames, |one| {
        text(&one.parts[0]) == "The Writer is on it"
    })
    .await;

    let stopped = cancel(&dsh, &task).await.unwrap();
    assert_eq!(state(&stopped), TaskState::Canceled);
    heard(&mut frames, |one| text(&one.parts[0]) == "It is stopped").await;
    assert_eq!(tasks(&dsh).await, std::slice::from_ref(&stopped));
    let did: ListSpaceActivityResponse =
        read(&dsh, "ListSpaceActivity", json!({ "spaceId": "default" })).await;
    assert_eq!(did.steps[0].kind(), step::Kind::WasStopped);
    assert_eq!(
        (did.steps[0].whom.as_str(), did.steps[0].failed),
        ("Writer", false)
    );
    let again = cancel(&dsh, &task).await.unwrap_err();
    assert_eq!(again.name(), "TaskNotCancelableError");

    // It stands where it began, between what was said before and after.
    let lines: Vec<_> = timeline(&dsh, "default").await.iter().map(line).collect();
    let expected = [
        format!("person: {WORK}"),
        format!("task {}", task.id),
        "SuperAgent: The Writer is on it".into(),
        "SuperAgent: It is stopped".into(),
    ];
    assert_eq!(lines, expected);
    dsh.stop().await;
}

/// A Space whose lead puts the Writer to work and then asks the person something.
async fn asking() -> Lab {
    let writer = json!({
        "description": TITLE, "prompt": WORK, "name": "writer", "agent_preset": "dsh-shell-bot-writer",
    });
    let question = json!({ "questions": [{ "id": "day", "question": "Which day?" }] });
    Lab::with_scripts(&json!([
        { "who": "You lead a Space", "steps": [
            { "answer": call("subagent", writer) },
            { "answer": call("ask_user_question", question) },
            { "after": "The user stopped this subagent", "answer": say("It is stopped") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": { "sequence": ["stall"] } }] },
    ]))
    .await
}

#[tokio::test]
async fn a_lead_that_waits_for_an_answer_stops_with_its_members() {
    let lab = asking().await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    space.say(&dsh, WORK).await;
    let (_, task) = until(&mut frames, WORK, TaskState::InputRequired).await;

    let stopped = cancel(&dsh, &task).await.unwrap();
    assert_eq!(state(&stopped), TaskState::Canceled);
    heard(&mut frames, |one| text(&one.parts[0]) == "It is stopped").await;
    // Nothing goes on, and nothing waits for the person any more.
    let [after] = &tasks(&dsh).await[..] else {
        panic!("another task has begun");
    };
    assert_eq!(state(after), TaskState::Canceled);
    let lines: Vec<_> = timeline(&dsh, &space.id).await.iter().map(line).collect();
    let expected = [
        format!("person: {WORK}"),
        format!("task {}", task.id),
        format!("General Bot > Writer ({TITLE}): {WORK}"),
        "Writer > General Bot (TASK_STATE_CANCELED): ".into(),
        "General Bot: It is stopped".into(),
    ];
    assert_eq!(lines, expected);
    // The same is the story of the task, but for what was said beside it.
    let story: Vec<_> = after.history.iter().map(line).collect();
    assert_eq!(story, [0, 2, 3].map(|at| expected[at].clone()));
    dsh.stop().await;
}

#[tokio::test]
async fn a_question_from_before_dsh_was_started_again_can_be_called_off() {
    let lab = asking().await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    space.say(&dsh, WORK).await;
    until(&mut frames, WORK, TaskState::InputRequired).await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let [waits] = &tasks(&dsh).await[..] else {
        panic!("one task, which still waits");
    };
    assert_eq!(state(waits), TaskState::InputRequired);
    let stopped = cancel(&dsh, waits).await.unwrap();
    assert_eq!(state(&stopped), TaskState::Canceled);
    dsh.stop().await;
}

#[tokio::test]
async fn the_person_talks_to_the_bot_of_a_task_while_it_works_and_after() {
    let mut slow = call("read", json!({ "file_path": "/nowhere" }));
    slow["chunkDelayMs"] = json!(700);
    let mut answer = call("read", json!({ "file_path": "/nowhere" }));
    answer["sequence"] = json!(["tool_call_success"]);
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", TITLE, WORK) },
            { "answer": say("The Writer is on it") },
            { "after": "Come at ten", "answer": say("Here it is") },
            { "after": "Kindly come at ten", "answer": say("Here is the kinder one") },
        ] },
        { "who": "You are the Writer", "steps": [
            { "answer": slow },
            { "after": "Make it short", "answer": say("Come at ten") },
            { "after": "Kinder, please", "answer": say("Kindly come at ten") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.default_space(&dsh).await;
    space.say(&dsh, WORK).await;
    let (_, task) = until(&mut frames, TITLE, TaskState::Working).await;

    let about = json!({ "taskId": task.id });
    tell(&dsh, "short", about.clone(), "Make it short")
        .await
        .unwrap();
    // An app sends it again when it got no answer.
    tell(&dsh, "short", about.clone(), "Make it short")
        .await
        .unwrap();
    let (_, first) = until(&mut frames, TITLE, TaskState::Completed).await;
    let told = [(Kind::Superagent, WORK), (Kind::Human, "Make it short")];
    assert_eq!(story(&first), told);
    assert_eq!(first.history[1].message_id, "short");
    assert_eq!(text(&first.artifacts[0].parts[0]), "Come at ten");
    heard(&mut frames, |one| text(&one.parts[0]) == "Here it is").await;

    let refused = tell(&dsh, "late", about, "Kinder, please")
        .await
        .unwrap_err();
    assert_eq!(refused.name(), "UnsupportedOperationError");
    dsh.stop().await;

    // The same Bot goes on, also after dsh has started again, and its lead brings what came of it.
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let about = json!({ "referenceTaskIds": [task.id] });
    tell(&dsh, "kinder", about, "Kinder, please").await.unwrap();
    let (_, second) = until(&mut frames, TITLE, TaskState::Completed).await;
    assert_eq!(story(&second), [(Kind::Human, "Kinder, please")]);
    assert_eq!(second.history[0].role(), Role::User);
    assert_eq!(
        second.history[0].reference_task_ids,
        std::slice::from_ref(&task.id)
    );
    assert_eq!(details(&second).title, TITLE);
    heard(&mut frames, |one| {
        text(&one.parts[0]) == "Here is the kinder one"
    })
    .await;
    dsh.stop().await;
}

#[tokio::test]
async fn what_the_person_says_about_a_leads_own_task_reaches_the_lead() {
    let question = json!({ "questions": [{ "id": "day", "question": "Which day?" }] });
    let lab = Lab::with_scripts(&json!([{ "who": "You lead a Space", "steps": [
        { "answer": call("ask_user_question", question) },
        { "after": "Saturday", "answer": say("Saturday it is") },
    ] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space: Session = lab.space(&dsh, &[]).await;
    space.say(&dsh, WORK).await;
    let (_, task) = until(&mut frames, WORK, TaskState::InputRequired).await;
    let about = json!({ "contextId": space.id, "taskId": task.id });
    tell(&dsh, "think", about, "Saturday, I think")
        .await
        .unwrap();
    // It doesn't answer the question, which goes on waiting until it is answered as one.
    let waits = tasks(&dsh).await.remove(0);
    assert_eq!(state(&waits), TaskState::InputRequired);
    let decision = &waits
        .status
        .as_ref()
        .unwrap()
        .message
        .as_ref()
        .unwrap()
        .parts[0];
    let decision = serde_json::to_value(&decision.metadata).unwrap()["dsh.decision"]["id"].take();
    let skipped = json!({ "message": {
        "messageId": "skip", "taskId": task.id, "role": "ROLE_USER",
        "parts": [{ "text": "", "metadata": { "dsh.answer": { "decisionId": decision } } }],
    } });
    service::call(&dsh, "SendMessage", skipped).await.unwrap();
    let (_, done) = until(&mut frames, WORK, TaskState::Completed).await;
    let words: Vec<_> = story(&done).into_iter().map(|(_, words)| words).collect();
    assert!(words.contains(&"Saturday, I think"), "{words:?}");
    assert_eq!(text(&done.artifacts[0].parts[0]), "Saturday it is");
    dsh.stop().await;
}
