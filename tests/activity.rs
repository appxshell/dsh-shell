//! What the lead of a Space did, step by step, and what the person allowed it or refused. In a real dsh with our plugin,
//! each agent on a script of its own.

use crate::{
    decisions::{decisions, reply},
    lab::Lab,
    protocol::{call, hand, heard, read, say, text, until},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service,
};
use dsh_protocol::{
    a2a::TaskState,
    dsh::{ListSpaceActivityResponse, Step, SyncFrame, activity::Now, answer, sync_frame::Payload},
};
use serde_json::{Value, json};

async fn steps(dsh: &Dsh, request: Value) -> ListSpaceActivityResponse {
    read(dsh, "ListSpaceActivity", request).await
}

/// A step in a line: whose leave it was, what was done, about what and with whom, and whether it didn't work out.
fn line(step: &Step) -> String {
    let leave = match step.verdict() {
        answer::Verdict::Unspecified => "",
        answer::Verdict::Allowed => "allowed: ",
        answer::Verdict::Refused => "refused: ",
    };
    let what = step.kind().as_str_name().trim_start_matches("KIND_");
    let failed = if step.failed { "failed" } else { "" };
    let words = [what, &step.about, &step.whom, failed];
    let words: Vec<_> = words.into_iter().filter(|word| !word.is_empty()).collect();
    leave.to_owned() + &words.join(" ")
}

/// Goes on until something has begun, and returns the task that it is for, if it is a Bot's, and what it is.
async fn begun(frames: &mut Subscription) -> (String, String) {
    loop {
        let frame = frames.next().await.expect("Sync ended").unwrap();
        let frame: SyncFrame = serde_json::from_value(frame).unwrap();
        if let Some(Payload::Activity(activity)) = frame.payload
            && let Some(Now::Working(working)) = activity.now
            && let Some(step) = working.step
        {
            return (activity.task_id, line(&step));
        }
    }
}

/// Goes on until a lead has given up.
async fn broke_off(frames: &mut Subscription) {
    loop {
        let frame = frames.next().await.expect("Sync ended").unwrap();
        if frame["activity"]["idle"]["failure"].is_string() {
            return;
        }
    }
}

fn write_the_sign(name: &str) -> Value {
    call(
        "bash",
        json!({
            "command": format!("echo open > ../{name}"), "description": format!("Write {name}"),
            "sandbox_permissions": "danger-full-access", "justification": "It goes outside",
        }),
    )
}

#[tokio::test]
async fn every_step_and_every_permission_is_in_the_log() {
    let lab = Lab::with_scripts(&json!([{ "who": "You lead a Space", "steps": [
        { "answer": call("team_task_create", json!({ "subject": "The sign", "description": "Write it" })) },
        { "answer": call("read", json!({ "file_path": "/nowhere/notes.md" })) },
        { "answer": write_the_sign("sign.txt") },
        { "answer": write_the_sign("other.txt") },
        { "answer": say("One sign is there") },
        { "answer": { "sequence": ["invalid_request"] } },
    ] }]))
    .await
    .with_shell();
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    space.say(&dsh, "Make the signs").await;
    for (id, verdict) in [
        ("one", "VERDICT_ALLOWED"),
        ("two", "VERDICT_ALLOWED"),
        ("three", "VERDICT_REFUSED"),
    ] {
        let (_, task) = until(&mut frames, "Make the signs", TaskState::InputRequired).await;
        let (asked, _) = &decisions(&task)[0];
        let answer = json!({ "decisionId": asked.id, "verdict": verdict });
        let mut message = reply(&task, &[(answer, "")]);
        message["message"]["messageId"] = json!(id);
        service::call(&dsh, "SendMessage", message).await.unwrap();
        until(&mut frames, "Make the signs", TaskState::Working).await;
    }
    heard(&mut frames, |one| {
        text(&one.parts[0]) == "One sign is there"
    })
    .await;
    space.say(&dsh, "And now?").await;
    broke_off(&mut frames).await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let all = steps(&dsh, json!({ "spaceId": space.id })).await;
    let lines: Vec<_> = all.steps.iter().map(line).collect();
    let why = &all.steps[0].about;
    assert!(why.contains("invalid request"), "{why}");
    let expected = [
        &format!("BROKE_OFF {why}"),
        "refused: RAN_COMMAND Write other.txt",
        "RAN_COMMAND Write other.txt failed",
        "allowed: RAN_COMMAND Write sign.txt",
        "RAN_COMMAND Write sign.txt",
        // Looking outside the Space's folders takes leave as well, and there was nothing to see.
        "allowed: READ_FILE notes.md",
        "READ_FILE notes.md failed",
        "PLANNED The sign",
    ];
    assert_eq!(lines, expected);
    dsh.stop().await;
}

#[tokio::test]
async fn what_a_lead_and_its_bot_are_at_is_told_as_they_begin() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", "Invitation", "Invite the neighbours") },
            { "after": "Dear neighbours", "answer": say("Here it is") },
        ] },
        { "who": "You are the Writer", "steps": [
            { "answer": call("read", json!({ "file_path": "/nowhere/notes.md" })) },
            { "answer": say("Dear neighbours") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.default_space(&dsh).await;
    space.say(&dsh, "Invite the neighbours").await;
    let lead = begun(&mut frames).await;
    assert_eq!(
        lead,
        (String::new(), "HANDED_WORK Invitation Writer".into())
    );
    let (task, step) = begun(&mut frames).await;
    assert_eq!(step, "READ_FILE notes.md");
    heard(&mut frames, |one| text(&one.parts[0]) == "Here it is").await;
    let listed = crate::protocol::tasks(&dsh).await;
    assert_eq!(listed[0].id, task);

    let all = steps(&dsh, json!({ "spaceId": "default" })).await;
    let lines: Vec<_> = all.steps.iter().map(line).collect();
    // What the Bot did in between is its own affair.
    assert_eq!(
        lines,
        ["GOT_WORK_BACK Writer", "HANDED_WORK Invitation Writer"]
    );
    let latest = steps(&dsh, json!({ "spaceId": "default", "pageSize": 1 })).await;
    assert_eq!(latest.steps, all.steps[..1]);
    let request = json!({ "spaceId": "default", "pageToken": latest.next_page_token });
    let earlier = steps(&dsh, request).await;
    assert_eq!(
        (&earlier.steps[..], &*earlier.next_page_token),
        (&all.steps[1..], "")
    );
    dsh.stop().await;
}
