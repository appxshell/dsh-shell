//! The other half of what M0 is about: a person asks in a Space, its lead splits the work among the members on the task
//! board, and what they bring back comes to the person. In a real dsh with our plugin, each agent on a script of its own.

use crate::lab::{Lab, Session, texts};
use dsh_shell_server::dsh::Dsh;
use serde_json::{Value, json};

const ASK: &str = "We open the shop on Saturday. Invite the neighbours, with the opening hours";

fn call(tool: &str, arguments: Value) -> Value {
    json!({ "sequence": ["tool_call_success"], "toolName": tool, "toolArguments": arguments.to_string() })
}

fn say(text: &str) -> Value {
    json!({ "sequence": ["success"], "successText": text })
}

/// Puts one piece of work on the board.
fn piece(subject: &str, blocked_by: &[&str]) -> Value {
    call(
        "team_task_create",
        json!({ "subject": subject, "description": subject, "blocked_by": blocked_by }),
    )
}

fn start(member: &str, prompt: &str) -> Value {
    call(
        "subagent",
        json!({
            "description": prompt, "prompt": prompt,
            "name": member, "agent_preset": format!("dsh-shell-bot-{member}"),
        }),
    )
}

fn assign(task: &str, member: &str) -> Value {
    call(
        "team_task_update",
        json!({ "task_id": task, "expected_revision": 1, "action": "reassign", "owner": member }),
    )
}

fn complete(task: &str) -> Value {
    call(
        "team_task_update",
        json!({ "task_id": task, "expected_revision": 2, "action": "complete" }),
    )
}

/// Goes on until the lead has said `text`, and returns what happened on the way.
async fn until(space: &mut Session, text: &str) -> Vec<Value> {
    let mut events = Vec::new();
    while !texts(&events, "assistant/message")
        .iter()
        .any(|said| said == text)
    {
        events.extend(space.turn().await);
    }
    events
}

/// Every state the board was in, one line each: the piece, its status and who has it.
fn board(events: &[Value]) -> Vec<String> {
    events
        .iter()
        .filter(|event| event["type"] == "team/task")
        .map(|event| {
            let task = &event["data"]["task"];
            let owner = task["ownerName"].as_str().unwrap_or("nobody");
            format!(
                "{}: {}, {owner}",
                task["subject"].as_str().unwrap(),
                task["status"].as_str().unwrap()
            )
        })
        .collect()
}

/// The members in the order they started, each in its own session.
async fn members(dsh: &Dsh, space: &Session, events: &[Value]) -> Vec<Session> {
    let mut members = Vec::new();
    for event in events
        .iter()
        .filter(|event| event["type"] == "subagent/catalog")
    {
        let id = event["data"]["childId"].as_str().unwrap();
        members.push(Session::follow_bot(dsh, &space.id, id).await);
    }
    members
}

fn preset(member: &Session) -> &str {
    let selected = member
        .history
        .iter()
        .find(|event| event["type"] == "agent-preset/selected")
        .unwrap();
    selected["data"]["agentPreset"].as_str().unwrap()
}

#[tokio::test]
async fn a_lead_runs_two_members_and_brings_back_what_they_made() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You lead a Space", "steps": [
            { "answer": piece("Opening hours", &[]) },
            { "answer": piece("Invitation", &["task-1"]) },
            { "answer": start("researcher", "Find out when the shop may open") },
            { "answer": assign("task-1", "researcher") },
            { "after": "Open from ten", "answer": complete("task-1") },
            { "answer": start("writer", "Invite the neighbours for ten") },
            { "answer": assign("task-2", "writer") },
            { "after": "Dear neighbours", "answer": complete("task-2") },
            { "answer": say("The invitation is ready") },
            { "after": "Make it shorter", "answer": call(
                "send_message", json!({ "agent": "writer", "message": "Half as long, please" }),
            ) },
            { "after": "Come at ten", "answer": say("The short one is ready") },
        ] },
        { "who": "You are the Researcher", "steps": [{ "answer": say("Open from ten") }] },
        { "who": "You are the Writer", "steps": [
            { "answer": say("Dear neighbours") },
            { "after": "Half as long", "answer": say("Come at ten") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut space = lab.space(&dsh).await;
    space.say(&dsh, ASK).await;
    let events = until(&mut space, "The invitation is ready").await;

    let progress = [
        "Opening hours: pending, nobody",
        "Invitation: pending, nobody",
        "Opening hours: in_progress, researcher",
        "Opening hours: completed, researcher",
        "Invitation: in_progress, writer",
        "Invitation: completed, writer",
    ];
    assert_eq!(
        board(&events),
        progress,
        "anyone who follows the Space sees how far it is"
    );

    // Each member is the Bot that was picked, and knows what the lead told it and nothing else.
    let team = members(&dsh, &space, &events).await;
    let presets: Vec<_> = team.iter().map(preset).collect();
    assert_eq!(
        presets,
        ["dsh-shell-bot-researcher", "dsh-shell-bot-writer"]
    );
    for (member, told) in team
        .iter()
        .zip(["Find out when", "Invite the neighbours for ten"])
    {
        let history = Value::from(member.history.clone()).to_string();
        assert!(history.contains(told), "{history}");
        assert!(!history.contains(ASK), "{history}");
    }
    dsh.stop().await;

    // The Space outlives dsh: its board is still there, and a member that has finished takes more work.
    let (dsh, _events) = lab.hold().await;
    let mut space = Session::follow(&dsh, &space.id).await;
    assert_eq!(board(&space.history), progress);
    space.say(&dsh, "Make it shorter").await;
    let events = until(&mut space, "The short one is ready").await;
    assert!(
        members(&dsh, &space, &events).await.is_empty(),
        "nobody new had to start"
    );
    dsh.stop().await;
}

#[tokio::test]
async fn a_lead_hears_that_a_member_failed() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You lead a Space", "steps": [
            { "answer": piece("Opening hours", &[]) },
            { "answer": start("researcher", "Find out when the shop may open") },
            { "after": "failed before it finished", "answer": say("The Researcher couldn't find out") },
        ] },
        { "who": "You are the Researcher", "steps": [{ "answer": { "sequence": ["invalid_request"] } }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    // As in dsh's own web interface, where the session is there before its preset is picked.
    let mut space = lab.session(&dsh).await;
    let pick = json!({ "agentId": space.id, "agentPreset": "dsh-shell-space" });
    dsh.call("agentPresets/select", pick).await.unwrap();
    space.say(&dsh, ASK).await;
    let events = until(&mut space, "The Researcher couldn't find out").await;
    assert_eq!(board(&events), ["Opening hours: pending, nobody"]);
    dsh.stop().await;
}
