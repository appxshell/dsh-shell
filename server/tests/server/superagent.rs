//! What M0 is about: a person asks the SuperAgent, it hands the work to a Bot, and the result comes back. In a real dsh
//! with our plugin, thinking with upstream's scripted model.

use crate::lab::{Lab, Session, texts};
use dsh_protocol::{
    a2a::{Task, TaskState, part::Content},
    dsh::TaskDetails,
};
use serde_json::{Value, json};

const ASK: &str = "Will it rain in Tokyo on Friday?";
const WORK: &str = r#"{"bot":"researcher","title":"Weather on Friday","instructions":"Find out whether it rains in Tokyo on Friday"}"#;

/// The model hands the work to a Bot, then follows `then`. It answers whoever asks next, the SuperAgent or the Bot, so
/// what follows has to be the same for both.
async fn lab(then: &str) -> Lab {
    let sequence = format!("tool_call_success,{then}");
    let script = ["--sequence", &sequence, "--tool-name", "dispatch_bot"];
    let answer = ["--success-text", "Rain from noon"];
    Lab::new(&[&script[..], &["--tool-arguments", WORK], &answer].concat()).await
}

/// Goes on until the SuperAgent has heard how the work ended and has said what it says to that.
async fn answered(session: &mut Session) -> Vec<Value> {
    let mut events = Vec::new();
    while ended(&events).is_none() {
        events.extend(session.turn().await);
    }
    events
}

/// The task as the SuperAgent's log has it from the start of the work.
fn opened(events: &[Value]) -> Option<Task> {
    let result = events.iter().find(|event| event["type"] == "tool/result")?;
    Some(serde_json::from_value(result["data"]["meta"].clone()).unwrap())
}

/// The same from the message that brings the result.
fn ended(events: &[Value]) -> Option<Task> {
    let message = events
        .iter()
        .find(|event| event["data"]["source"]["kind"] == "dsh-shell-task")?;
    let task = message["data"]["source"]["task"].clone();
    Some(serde_json::from_value(task).unwrap())
}

fn text(content: Option<&Content>) -> &str {
    match content {
        Some(Content::Text(text)) => text,
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn one_ask_goes_to_a_bot_and_its_result_comes_back() {
    let lab = lab("success").await;
    let (dsh, _events) = lab.hold().await;
    let mut conversation = lab.conversation(&dsh).await;
    conversation.say(&dsh, ASK).await;
    let events = answered(&mut conversation).await;

    let start = opened(&events).unwrap();
    assert_eq!(start.status.as_ref().unwrap().state(), TaskState::Working);
    let details = serde_json::to_value(start.metadata.as_ref().unwrap()).unwrap();
    let details: TaskDetails = serde_json::from_value(details["dsh.task"].clone()).unwrap();
    assert_eq!(
        (details.title.as_str(), details.bot_id.as_str()),
        ("Weather on Friday", "researcher")
    );

    let end = ended(&events).unwrap();
    assert_eq!((&end.id, &end.context_id), (&start.id, &start.context_id));
    assert_eq!(end.status.as_ref().unwrap().state(), TaskState::Completed);
    let [artifact] = end.artifacts.as_slice() else {
        panic!("{end:?}");
    };
    assert_eq!(text(artifact.parts[0].content.as_ref()), "Rain from noon");
    assert_eq!(
        texts(&events, "assistant/message").last().unwrap(),
        "Rain from noon",
        "the person hears it from the SuperAgent"
    );

    // The Bot worked on its own, on what it was told and nothing else.
    let child = events
        .iter()
        .find(|event| event["type"] == "subagent/catalog")
        .unwrap();
    let child = child["data"]["childId"].as_str().unwrap();
    let bot = Session::follow_bot(&dsh, &conversation.id, child).await;
    let preset = bot
        .history
        .iter()
        .find(|event| event["type"] == "agent-preset/selected")
        .unwrap();
    assert_eq!(preset["data"]["agentPreset"], "dsh-shell-bot-researcher");
    let told: Vec<_> = bot
        .history
        .iter()
        .filter(|event| event["type"] == "user/message")
        .map(Value::to_string)
        .collect();
    assert!(told[0].contains("Find out whether it rains"), "{told:?}");
    assert!(!told.concat().contains(ASK), "{told:?}");
    dsh.stop().await;

    // The conversation keeps the task when dsh starts again, and goes on.
    let (dsh, _events) = lab.hold().await;
    let mut conversation = Session::follow(&dsh, &conversation.id).await;
    assert_eq!(ended(&conversation.history), Some(end));
    conversation.say(&dsh, "Thanks").await;
    conversation.turn().await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_bot_that_fails_is_told_as_a_failure() {
    // The Bot and the SuperAgent's own next step fail alike; what brings the result still gets an answer.
    let lab = lab("invalid_request,invalid_request,success").await;
    let (dsh, _events) = lab.hold().await;
    let mut conversation = lab.conversation(&dsh).await;
    conversation.say(&dsh, ASK).await;
    let events = answered(&mut conversation).await;

    let end = ended(&events).unwrap();
    let status = end.status.unwrap();
    assert_eq!(status.state(), TaskState::Failed);
    let reason = &status.message.unwrap().parts[0];
    assert!(text(reason.content.as_ref()).contains("400"), "{reason:?}");
    assert!(end.artifacts.is_empty());
    assert_eq!(
        texts(&events, "assistant/message").last().unwrap(),
        "Rain from noon"
    );
    dsh.stop().await;
}

#[tokio::test]
async fn a_conversation_stays_without_a_task_board() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    let mut conversation = lab.conversation(&dsh).await;
    // As a person can in dsh's own interface, by accident or for other sessions.
    let on = json!({ "agentId": conversation.id, "enabled": true });
    dsh.call("agentTeams/setEnabled", on).await.unwrap();
    conversation.say(&dsh, "Hello").await;
    let modes: Vec<_> = conversation
        .turn()
        .await
        .into_iter()
        .filter(|event| event["type"] == "team/mode")
        .map(|event| event["data"]["enabled"].clone())
        .collect();
    assert_eq!(modes, [true, false]);
    dsh.stop().await;
}
