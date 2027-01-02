//! What M0 is about: a person asks the SuperAgent, it hands the work to a Bot, and the result comes back. In a real dsh
//! with our plugin, each agent on a script of its own.

use crate::{
    lab::{Lab, Session, texts},
    protocol::{call, details, hand, say, state, tasks, text, until},
};
use dsh_host::service;
use dsh_protocol::a2a::{Role, Task, TaskState};
use serde_json::{Value, json};

const ASK: &str = "Will it rain in Tokyo on Friday?";
const TITLE: &str = "Weather on Friday";
const WORK: &str = "Find out whether it rains in Tokyo on Friday";

/// Goes on until the SuperAgent has said `answer`.
async fn answered(session: &mut Session, answer: &str) -> Vec<Value> {
    let mut events = Vec::new();
    while !texts(&events, "assistant/message")
        .iter()
        .any(|said| said == answer)
    {
        events.extend(session.turn().await);
    }
    events
}

/// What the Bot was told in a task, and the tasks that this goes on from.
fn told(task: &Task) -> (&str, &[String]) {
    let [message] = task.history.as_slice() else {
        panic!("{task:?}");
    };
    assert_eq!(message.role(), Role::User);
    (text(&message.parts[0]), &message.reference_task_ids)
}

#[tokio::test]
async fn one_ask_goes_to_a_bot_which_goes_on_when_asked_for_more() {
    let more = json!({ "agent": "researcher-1", "message": "Find out about Saturday too" });
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("researcher-1", TITLE, WORK) },
            { "after": "Rain from noon", "answer": say("Take an umbrella") },
            { "after": "And on Saturday?", "answer": call("send_message", more) },
            { "after": "Sun all day", "answer": say("Leave it at home") },
        ] },
        // Nothing that only a lead has, and no task board.
        { "who": "You are the Researcher", "tools": ["edit", "forget", "glob", "grep", "read", "remember", "web_fetch", "web_search", "write"], "steps": [
            { "answer": say("Rain from noon") },
            { "after": "about Saturday", "answer": say("Sun all day") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut space = lab.default_space(&dsh).await;
    space.say(&dsh, ASK).await;
    let events = answered(&mut space, "Take an umbrella").await;

    let ended = tasks(&dsh).await;
    let [first] = ended.as_slice() else {
        panic!("{ended:?}");
    };
    assert_eq!(first.context_id, "default");
    assert_eq!(details(first).title, TITLE);
    assert_eq!(details(first).bot_id, "researcher");
    assert_eq!(state(first), TaskState::Completed);
    assert_eq!(told(first), (WORK, &[][..]));
    assert_eq!(text(&first.artifacts[0].parts[0]), "Rain from noon");

    // The Bot worked on its own, on what it was told and nothing else.
    let child = events
        .iter()
        .find(|event| event["type"] == "subagent/catalog")
        .unwrap();
    let child = child["data"]["childId"].as_str().unwrap();
    let bot = Session::follow_bot(&dsh, &space.id, child).await;
    let history = Value::from(bot.history).to_string();
    assert!(history.contains("dsh-shell-bot-researcher") && history.contains(WORK));
    assert!(!history.contains(ASK), "{history}");
    dsh.stop().await;

    // The Space keeps the task when dsh starts again, and the same Bot takes more of the same work.
    let (dsh, _events) = lab.hold().await;
    let mut space = Session::follow(&dsh, &space.id).await;
    assert_eq!(tasks(&dsh).await, ended);
    space.say(&dsh, "And on Saturday?").await;
    answered(&mut space, "Leave it at home").await;
    let both = tasks(&dsh).await;
    let [second, same] = both.as_slice() else {
        panic!("{both:?}");
    };
    assert_eq!(same, first);
    let about = |task: &Task| (details(task).title, details(task).bot_id);
    assert_eq!(about(second), about(first));
    assert_eq!(
        told(second),
        ("Find out about Saturday too", &[first.id.clone()][..])
    );
    assert_eq!(text(&second.artifacts[0].parts[0]), "Sun all day");
    dsh.stop().await;
}

#[tokio::test]
async fn a_bot_that_fails_is_told_as_a_failure() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("researcher-1", TITLE, WORK) },
            { "after": "failed before it finished", "answer": say("The Researcher couldn't find out") },
        ] },
        { "who": "You are the Researcher", "steps": [{ "answer": { "sequence": ["invalid_request"] } }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut space = lab.default_space(&dsh).await;
    space.say(&dsh, ASK).await;
    answered(&mut space, "The Researcher couldn't find out").await;

    let task = tasks(&dsh).await.remove(0);
    assert_eq!(state(&task), TaskState::Failed);
    let reason = task.status.unwrap().message.unwrap();
    assert!(
        text(&reason.parts[0]).contains("invalid request"),
        "{reason:?}"
    );
    assert!(task.artifacts.is_empty());
    dsh.stop().await;
}

#[tokio::test]
async fn work_that_is_called_off_is_canceled() {
    let stop = json!({ "agent": "researcher-1" });
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("researcher-1", TITLE, WORK) },
            { "after": "Never mind", "answer": call("interrupt_agent", stop) },
        ] },
        { "who": "You are the Researcher", "steps": [{ "answer": { "sequence": ["stall"] } }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.default_space(&dsh).await;
    space.say(&dsh, ASK).await;
    until(&mut frames, TITLE, TaskState::Working).await;
    space.say(&dsh, "Never mind").await;
    until(&mut frames, TITLE, TaskState::Canceled).await;
    dsh.stop().await;
}

#[tokio::test]
async fn the_default_space_stays_without_a_task_board() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    let mut space = lab.default_space(&dsh).await;
    // As a person can in dsh's own interface, by accident or for other sessions.
    let on = json!({ "agentId": space.id, "enabled": true });
    dsh.call("agentTeams/setEnabled", on).await.unwrap();
    space.say(&dsh, "Hello").await;
    let modes: Vec<_> = space
        .turn()
        .await
        .into_iter()
        .filter(|event| event["type"] == "team/mode")
        .map(|event| event["data"]["enabled"].clone())
        .collect();
    assert_eq!(modes, [true, false]);
    dsh.stop().await;
}
