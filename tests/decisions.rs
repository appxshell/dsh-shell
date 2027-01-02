//! A person decides through the DSH protocol: answers what a lead asks, in time or later, and allows or refuses what it
//! needs leave for. Then the work goes on. In a real dsh with our plugin, each agent on a script of its own.

use std::fs;

use crate::{
    lab::{Events, Lab, Session, texts},
    protocol::{added, call, heard, read, say, text, until},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service::{self, CallError},
};
use dsh_protocol::{
    a2a::{Message, Part, Task, TaskState},
    dsh::{Decision, ListSpaceTimelineResponse, decision::Kind},
};
use serde_json::{Value, json};

const ASK: &str = "Open the shop";

/// What a task waits for, and the words of each.
pub fn decisions(task: &Task) -> Vec<(Decision, String)> {
    let waiting = task.status.as_ref().unwrap().message.as_ref().unwrap();
    waiting
        .parts
        .iter()
        .map(|part| {
            let decision = added(part.metadata.as_ref(), "dsh.decision");
            (decision, text(part).to_owned())
        })
        .collect()
}

/// A message that answers a task, with what is said to each decision: the `Answer`, and the person's own words.
pub fn reply(task: &Task, answers: &[(Value, &str)]) -> Value {
    let parts: Vec<_> = answers
        .iter()
        .map(|(answer, words)| json!({ "text": words, "metadata": { "dsh.answer": answer } }))
        .collect();
    json!({ "message": {
        "messageId": "answer", "taskId": task.id, "role": "ROLE_USER", "parts": parts,
    } })
}

async fn send(dsh: &Dsh, message: Value) -> Result<Value, CallError> {
    service::call(dsh, "SendMessage", message).await
}

fn ask(questions: Value, more: Value) -> Value {
    let mut arguments = json!({ "questions": questions });
    let fields = arguments.as_object_mut().unwrap();
    fields.extend(more.as_object().unwrap().clone());
    call("ask_user_question", arguments)
}

fn which_day() -> Value {
    json!([{ "id": "day", "question": "Which day?", "options": [{ "label": "Saturday" }, { "label": "Monday" }] }])
}

/// The model's tool call that writes a sign outside the Space's folder, which takes the person's leave.
fn write_the_sign() -> Value {
    call(
        "bash",
        json!({
            "command": "echo open > ../sign.txt", "description": "Write the sign",
            "sandbox_permissions": "danger-full-access", "justification": "The sign goes outside",
        }),
    )
}

/// A lead that follows these steps, until its task waits for the person.
struct Asking {
    dsh: Dsh,
    /// While nobody reads them, dsh can't be reached.
    _events: Events,
    frames: Subscription,
    space: Session,
    task: Task,
}

async fn asking(lab: &Lab) -> Asking {
    let (dsh, events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    space.say(&dsh, ASK).await;
    let (_, task) = until(&mut frames, ASK, TaskState::InputRequired).await;
    Asking {
        dsh,
        _events: events,
        frames,
        space,
        task,
    }
}

async fn lead(steps: Value) -> Lab {
    Lab::with_scripts(&json!([{ "who": "You lead a Space", "steps": steps }])).await
}

/// What was asked and answered last in a Space, as it stands among the messages: each text, with what it is.
async fn settled(dsh: &Dsh, space: &str) -> Vec<(String, Value)> {
    let request = json!({ "spaceId": space });
    let said: ListSpaceTimelineResponse = read(dsh, "ListSpaceTimeline", request).await;
    asked_and_answered(said.messages.iter().rfind(|one| settles(one)).unwrap())
}

fn settles(message: &Message) -> bool {
    message.parts[0].metadata.is_some()
}

fn asked_and_answered(message: &Message) -> Vec<(String, Value)> {
    let parts = message.parts.iter();
    let what = |part: &Part| serde_json::to_value(part.metadata.as_ref().unwrap()).unwrap();
    parts
        .map(|part| (text(part).to_owned(), what(part)))
        .collect()
}

/// Goes on until the lead has said this, and returns what its tools gave it on the way.
async fn said(space: &mut Session, words: &str) -> Vec<String> {
    let mut events = Vec::new();
    while !texts(&events, "assistant/message")
        .iter()
        .any(|said| said == words)
    {
        events.extend(space.turn().await);
    }
    texts(&events, "tool/result")
}

#[tokio::test]
async fn the_work_goes_on_with_the_answer() {
    let questions = json!([
        { "id": "day", "question": "Which day?", "options": [{ "label": "Saturday" }, { "label": "Monday" }] },
        { "id": "who", "question": "Who comes?", "multi_select": true,
          "options": [{ "label": "Neighbours" }, { "label": "Friends" }, { "label": "Family" }] },
        { "id": "name", "question": "What is it called?" },
        { "id": "music", "question": "Any music?" },
    ]);
    let lab = lead(json!([
        { "answer": ask(questions, json!({})) },
        { "answer": say("We open on Saturday") },
    ]))
    .await;
    let Asking {
        dsh,
        mut frames,
        mut space,
        task,
        _events,
    } = asking(&lab).await;

    let asked = decisions(&task);
    let words: Vec<_> = asked.iter().map(|(_, words)| words.as_str()).collect();
    assert_eq!(
        words,
        [
            "Which day?",
            "Who comes?",
            "What is it called?",
            "Any music?"
        ]
    );
    let id = |at: usize| asked[at].0.id.as_str();
    assert!(
        asked
            .iter()
            .all(|(one, _)| one.request_id == asked[0].0.request_id)
    );

    let wrong = [
        (json!({ "decisionId": id(0), "selected": ["Friday"] }), ""),
        (
            json!({ "decisionId": id(0), "selected": ["Saturday"] }),
            "or Monday",
        ),
        (
            json!({ "decisionId": id(0), "selected": ["Saturday", "Monday"] }),
            "",
        ),
    ];
    for answer in wrong {
        let refused = send(&dsh, reply(&task, &[answer])).await.unwrap_err();
        assert_eq!(refused.name(), "InvalidParamsError", "{refused}");
    }
    let mut elsewhere = reply(&task, &[(json!({ "decisionId": id(0) }), "")]);
    elsewhere["message"]["contextId"] = json!("default");
    let refused = send(&dsh, elsewhere).await.unwrap_err();
    assert_eq!(refused.name(), "InvalidParamsError", "{refused}");

    let answer = reply(
        &task,
        &[
            (json!({ "decisionId": id(0), "selected": ["Saturday"] }), ""),
            (
                json!({ "decisionId": id(1), "selected": ["Neighbours", "Family"] }),
                "and the baker",
            ),
            (json!({ "decisionId": id(2) }), "Corner Books"),
        ],
    );
    assert_eq!(send(&dsh, answer.clone()).await.unwrap(), json!({}));
    let (states, _) = until(&mut frames, ASK, TaskState::Completed).await;
    assert_eq!(states, [TaskState::Working, TaskState::Completed]);
    let heard: Value =
        serde_json::from_str(&said(&mut space, "We open on Saturday").await[0]).unwrap();
    assert_eq!(
        heard["answers"],
        json!([
            { "id": "day", "selected": ["Saturday"] },
            { "id": "who", "selected": ["Neighbours", "Family"], "custom": "and the baker" },
            { "id": "name", "selected": [], "custom": "Corner Books" },
            { "id": "music", "selected": [] },
        ])
    );

    let words: Vec<_> = settled(&dsh, &space.id).await;
    let words: Vec<_> = words.iter().map(|(words, _)| words.as_str()).collect();
    assert_eq!(
        words,
        [
            "Which day?",
            "",
            "Who comes?",
            "and the baker",
            "What is it called?",
            "Corner Books",
            "Any music?",
            ""
        ]
    );

    // Another device, or this one again because it heard nothing.
    let refused = send(&dsh, answer).await.unwrap_err();
    assert_eq!(refused.name(), "dshNotWaitingError", "{refused}");
    dsh.stop().await;
}

/// A lead that stops waiting after a second, and then says that it goes on.
async fn lead_that_goes_on() -> Lab {
    lead(json!([
        { "answer": ask(which_day(), json!({ "timeout": 1 })) },
        { "answer": say("I have begun with the sign") },
        { "after": "answer_to_pending_question", "answer": say("Saturday it is") },
    ]))
    .await
}

fn saturday(task: &Task) -> Value {
    let (asked, _) = &decisions(task)[0];
    let answer = json!({ "decisionId": asked.id, "selected": ["Saturday"] });
    reply(task, &[(answer, "")])
}

#[tokio::test]
async fn a_late_answer_still_counts() {
    let lab = lead_that_goes_on().await;
    let Asking {
        dsh,
        mut frames,
        mut space,
        task,
        _events,
    } = asking(&lab).await;
    said(&mut space, "I have begun with the sign").await;
    let waiting: Task = read(&dsh, "GetTask", json!({ "id": task.id })).await;
    // What the lead has said since then cost something more.
    assert_eq!(waiting.status, task.status, "it waits though nobody works");

    send(&dsh, saturday(&task)).await.unwrap();
    until(&mut frames, ASK, TaskState::Completed).await;
    said(&mut space, "Saturday it is").await;
    let (_, answer) = &settled(&dsh, &space.id).await[1];
    assert_eq!(answer["dsh.answer"]["selected"], json!(["Saturday"]));
    let refused = send(&dsh, saturday(&task)).await.unwrap_err();
    assert_eq!(refused.name(), "dshNotWaitingError", "{refused}");
    dsh.stop().await;
}

#[tokio::test]
async fn a_late_answer_given_in_dsh_counts_too() {
    let lab = lead_that_goes_on().await;
    let Asking {
        dsh,
        mut frames,
        mut space,
        task,
        _events,
    } = asking(&lab).await;
    said(&mut space, "I have begun with the sign").await;
    let (asked, _) = &decisions(&task)[0];
    let (_, call) = asked.request_id.split_once('/').unwrap();
    let answer = json!({
        "agentId": space.id, "callId": call,
        "answer": { "answers": [{ "id": "day", "selected": ["Saturday"] }] },
    });
    assert_eq!(
        dsh.call("userQuestions/answer", answer).await.unwrap(),
        true
    );
    until(&mut frames, ASK, TaskState::Completed).await;
    dsh.stop().await;
}

#[tokio::test]
async fn a_question_outlives_dsh() {
    let lab = lead_that_goes_on().await;
    let Asking {
        dsh,
        mut space,
        task,
        _events,
        ..
    } = asking(&lab).await;
    said(&mut space, "I have begun with the sign").await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let waiting: Task = read(&dsh, "GetTask", json!({ "id": task.id })).await;
    assert_eq!(
        (&waiting.status, &waiting.history),
        (&task.status, &task.history)
    );
    send(&dsh, saturday(&task)).await.unwrap();
    let (states, done) = until(&mut frames, ASK, TaskState::Completed).await;
    assert_eq!(states, [TaskState::Working, TaskState::Completed]);
    assert_eq!(done.id, task.id, "the same task goes on");
    dsh.stop().await;
}

/// The lead still waits when dsh goes, which ends the call that asked. `hears` is how the answer reaches it then.
async fn answered_after(stop: impl AsyncFnOnce(&Lab) -> Task, hears: &str) {
    let lab = lead(json!([
        { "answer": ask(which_day(), json!({})) },
        { "after": hears, "answer": say("Saturday it is") },
    ]))
    .await;
    let task = stop(&lab).await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    send(&dsh, saturday(&task)).await.unwrap();
    until(&mut frames, ASK, TaskState::Completed).await;
    let space = json!({ "spaceId": task.context_id });
    let said: ListSpaceTimelineResponse = read(&dsh, "ListSpaceTimeline", space).await;
    let last = said.messages.last().unwrap();
    assert_eq!(text(&last.parts[0]), "Saturday it is");
    dsh.stop().await;
}

#[tokio::test]
async fn a_question_outlives_dsh_that_is_stopped_while_the_lead_waits() {
    answered_after(
        async |lab| {
            let Asking {
                dsh, task, _events, ..
            } = asking(lab).await;
            dsh.stop().await;
            task
        },
        r"Which day?\nSaturday",
    )
    .await;
}

#[tokio::test]
async fn a_question_outlives_dsh_that_is_killed_while_the_lead_waits() {
    answered_after(
        async |lab| {
            let mut running = lab.start().await;
            let (dsh, _events) = lab.connect().await;
            let mut frames = service::sync(&dsh).await.unwrap();
            lab.space(&dsh, &[]).await.say(&dsh, ASK).await;
            let (_, task) = until(&mut frames, ASK, TaskState::InputRequired).await;
            running.kill().await.unwrap();
            dsh.stop().await;
            task
        },
        "answer_to_pending_question",
    )
    .await;
}

/// Gives this answer to a lead that wants to write the sign, and returns whether the sign was written.
async fn sign_written(verdict: &str) -> bool {
    let lab = lead(json!([{ "answer": write_the_sign() }, { "answer": say("That was it") }]))
        .await
        .with_shell();
    let Asking {
        dsh,
        mut frames,
        task,
        _events,
        ..
    } = asking(&lab).await;
    let (asked, why) = decisions(&task).remove(0);
    assert_eq!(
        (asked.kind(), asked.tool.as_str()),
        (Kind::Approval, "bash")
    );
    assert!(why.contains("The sign goes outside"), "{why}");
    let input: Value = serde_json::from_str(&asked.tool_input).unwrap();
    assert_eq!(input["command"], "echo open > ../sign.txt");

    let refused = send(
        &dsh,
        reply(&task, &[(json!({ "decisionId": asked.id }), "Go on")]),
    )
    .await
    .unwrap_err();
    assert_eq!(refused.name(), "InvalidParamsError", "{refused}");
    assert!(!lab.outside("sign.txt").exists());

    let answer = json!({ "decisionId": asked.id, "verdict": verdict });
    send(&dsh, reply(&task, &[(answer, "")])).await.unwrap();
    let told = heard(&mut frames, settles).await;
    until(&mut frames, ASK, TaskState::Completed).await;
    let kept = settled(&dsh, &task.context_id).await;
    assert_eq!(asked_and_answered(&told), kept);
    assert_eq!(kept[0].0, why);
    assert_eq!(kept[0].1["dsh.decision"]["toolInput"], asked.tool_input);
    assert_eq!(kept[1].1["dsh.answer"]["verdict"], verdict);
    dsh.stop().await;
    fs::read_to_string(lab.outside("sign.txt")).is_ok_and(|sign| sign == "open\n")
}

#[tokio::test]
async fn an_action_is_done_once_it_is_allowed() {
    assert!(sign_written("VERDICT_ALLOWED").await);
}

#[tokio::test]
async fn an_action_that_is_refused_is_not_done() {
    assert!(!sign_written("VERDICT_REFUSED").await);
}

#[tokio::test]
async fn an_action_is_withdrawn_when_dsh_stops() {
    let lab = lead(json!([{ "answer": write_the_sign() }]))
        .await
        .with_shell();
    let Asking {
        dsh, task, _events, ..
    } = asking(&lab).await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let after: Task = read(&dsh, "GetTask", json!({ "id": task.id })).await;
    assert_eq!(after.status.unwrap().state(), TaskState::Failed);
    let (asked, _) = &decisions(&task)[0];
    let allow = json!({ "decisionId": asked.id, "verdict": "VERDICT_ALLOWED" });
    let refused = send(&dsh, reply(&task, &[(allow, "")])).await.unwrap_err();
    assert_eq!(refused.name(), "dshNotWaitingError", "{refused}");
    assert!(!lab.outside("sign.txt").exists());
    dsh.stop().await;
}
