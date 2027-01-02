//! A person speaks in a Space through the DSH protocol: what they say goes in, and what the lead answers comes out as it
//! is said, to everyone who listens. In a real dsh with our plugin and upstream's scripted model.

use crate::{
    lab::{Lab, PATIENCE},
    protocol::{added, call, is_work, read, say, text},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service::{self, CallError},
};
use dsh_protocol::{
    a2a::{Message, Role, stream_response},
    dsh::{
        ListSpaceTimelineResponse, Participant, SyncFrame, activity::Now, participant::Kind,
        sync_frame::Payload,
    },
};
use serde_json::{Value, json};
use tokio::time::timeout;

const ANSWER: &str = "Take an umbrella on Friday";

async fn send(dsh: &Dsh, space: &str, id: &str, text: &str) -> Value {
    let message = json!({
        "messageId": id, "contextId": space, "role": "ROLE_USER", "parts": [{ "text": text }],
    });
    service::call(dsh, "SendMessage", json!({ "message": message }))
        .await
        .unwrap()
}

async fn timeline(dsh: &Dsh, request: Value) -> ListSpaceTimelineResponse {
    read(dsh, "ListSpaceTimeline", request).await
}

/// Who said what, by whether it was the person.
fn lines(messages: &[Message]) -> Vec<(bool, &str)> {
    messages
        .iter()
        .map(|message| (message.role() == Role::User, text(&message.parts[0])))
        .collect()
}

fn speaker(message: &Message) -> Participant {
    added(message.metadata.as_ref(), "dsh.participant")
}

/// What a device makes of the stream: the messages, and the one that grows.
#[derive(Debug, Default)]
struct Heard {
    messages: Vec<Message>,
    saying: String,
    /// How often text that had begun to come was taken back.
    void: usize,
    /// Why the lead broke off, once it has nothing more to do.
    ended: Option<String>,
}

impl Heard {
    async fn next(&mut self, frames: &mut Subscription) {
        let frame = timeout(PATIENCE, frames.next()).await.expect("no frame");
        let frame: SyncFrame = serde_json::from_value(frame.unwrap().unwrap()).unwrap();
        match frame.payload.unwrap() {
            Payload::Activity(activity) => match activity.now.unwrap() {
                Now::Working(_) => {
                    self.void += usize::from(!self.saying.is_empty());
                    self.saying.clear();
                }
                Now::Saying(more) => self.saying += &more,
                Now::Idle(idle) => self.ended = Some(idle.failure),
            },
            Payload::A2a(event) => {
                if let Some(stream_response::Payload::Message(message)) = event.payload
                    && !is_work(&message)
                {
                    if message.role() == Role::Agent {
                        assert_eq!(self.saying, text(&message.parts[0]), "it grew into this");
                        self.saying.clear();
                    }
                    self.messages.push(message);
                }
            }
            Payload::Versions(_)
            | Payload::Space(_)
            | Payload::Contents(_)
            | Payload::Memory(_)
            | Payload::Schedules(_)
            | Payload::Bots(_) => {}
        }
    }

    async fn finished(mut self, frames: &mut Subscription) -> Self {
        while self.ended.is_none() {
            self.next(frames).await;
        }
        self
    }
}

#[tokio::test]
async fn what_is_said_comes_as_it_is_said_and_stays() {
    let thought = "They must not see this";
    let lab = Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "answer": {
            "sequence": ["reasoning_success"], "reasoningText": thought, "successText": ANSWER, "chunkSize": 5,
        } },
        { "answer": say("You are welcome") },
    ] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    assert_eq!(
        send(&dsh, "default", "ask", "Will it rain?").await,
        json!({})
    );
    let heard = Heard::default().finished(&mut frames).await;
    assert_eq!(
        lines(&heard.messages),
        [(true, "Will it rain?"), (false, ANSWER)]
    );
    assert_eq!(heard.messages[0].message_id, "ask");
    assert_eq!(speaker(&heard.messages[0]).kind(), Kind::Human);
    assert_eq!(speaker(&heard.messages[1]).kind(), Kind::Superagent);
    assert_eq!((heard.void, heard.ended.as_deref()), (0, Some("")));

    // An app that lost the answer to the call sends the same message again.
    send(&dsh, "default", "ask", "Will it rain?").await;
    send(&dsh, "default", "thanks", "Thanks").await;
    let heard = Heard::default().finished(&mut frames).await;
    let thanks = [(true, "Thanks"), (false, "You are welcome")];
    assert_eq!(lines(&heard.messages), thanks);
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let all = timeline(&dsh, json!({ "spaceId": "default" })).await;
    let said = [
        (true, "Will it rain?"),
        (false, ANSWER),
        thanks[0],
        thanks[1],
    ];
    assert_eq!(lines(&all.messages), said);
    assert_eq!(all.messages[2..], heard.messages, "the same as was told");
    assert_eq!(all.next_page_token, "");
    let latest = timeline(&dsh, json!({ "spaceId": "default", "pageSize": 3 })).await;
    assert_eq!(latest.messages, all.messages[1..]);
    let earlier = json!({ "spaceId": "default", "pageToken": latest.next_page_token });
    let first = timeline(&dsh, earlier).await;
    assert_eq!(first.messages, all.messages[..1]);
    assert_eq!(first.next_page_token, "");
    dsh.stop().await;
}

#[tokio::test]
async fn in_a_space_its_lead_answers_and_not_the_members() {
    let member = json!({
        "description": "Invitation", "prompt": "Invite them", "name": "writer", "agent_preset": "dsh-shell-bot-writer",
    });
    let lab = Lab::with_scripts(&json!([
        { "who": "You lead a Space", "steps": [
            { "answer": call("subagent", member) },
            { "answer": say("The Writer is on it") },
            { "after": "Dear neighbours", "answer": say("It is ready") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": say("Dear neighbours") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let space = lab.space(&dsh, &[]).await;
    // Until its first turn it is a Space to nobody, so that turn is begun as a person does in dsh.
    space.say(&dsh, "Invite the neighbours").await;
    let mut heard = Heard::default();
    while heard.messages.len() < 3 {
        heard.next(&mut frames).await;
    }
    let said = [
        (true, "Invite the neighbours"),
        (false, "The Writer is on it"),
        (false, "It is ready"),
    ];
    assert_eq!(lines(&heard.messages), said);
    assert!(heard.messages.iter().all(|one| one.context_id == space.id));
    let lead = speaker(&heard.messages[1]);
    assert_eq!(
        (
            lead.kind(),
            lead.bot_id.as_str(),
            lead.display_name.as_str()
        ),
        (Kind::Bot, "general", "General Bot")
    );
    // It was idle while the Writer worked.
    assert_eq!(heard.ended.take().as_deref(), Some(""));
    heard.finished(&mut frames).await;

    send(&dsh, &space.id, "thanks", "Thanks").await;
    Heard::default().finished(&mut frames).await;
    let mut all = timeline(&dsh, json!({ "spaceId": space.id })).await;
    all.messages.retain(|message| !is_work(message));
    assert_eq!(lines(&all.messages)[..3], said);
    assert_eq!(all.messages[3].message_id, "thanks");
    dsh.stop().await;
}

#[tokio::test]
async fn a_device_that_joins_in_the_middle_misses_nothing() {
    let lab = Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "answer": {
            "sequence": ["slow_success"], "successText": ANSWER.repeat(20), "chunkSize": 10, "chunkDelayMs": 40,
        } },
    ] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    send(&dsh, "default", "ask", "Will it rain?").await;
    let mut first = Heard::default();
    while first.saying.is_empty() {
        first.next(&mut frames).await;
    }
    assert!(first.ended.is_none());

    // What a device makes of it is checked with every message that ends.
    let mut late = service::sync(&dsh).await.unwrap();
    let second = Heard::default().finished(&mut late).await;
    assert_eq!(second.messages.len(), 1);
    first.finished(&mut frames).await;
    dsh.stop().await;
}

#[tokio::test]
async fn an_answer_that_breaks_off_is_said_anew_or_given_up() {
    let lab = Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "answer": { "sequence": ["partial_disconnect"], "partialText": "Take an" } },
        { "answer": say(ANSWER) },
        { "answer": { "sequence": ["invalid_request"] } },
    ] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    send(&dsh, "default", "ask", "Will it rain?").await;
    let heard = Heard::default().finished(&mut frames).await;
    assert_eq!(
        lines(&heard.messages),
        [(true, "Will it rain?"), (false, ANSWER)]
    );
    assert_eq!((heard.void, heard.ended.as_deref()), (1, Some("")));

    send(&dsh, "default", "again", "And on Saturday?").await;
    let heard = Heard::default().finished(&mut frames).await;
    assert_eq!(lines(&heard.messages), [(true, "And on Saturday?")]);
    assert!(!heard.ended.as_ref().unwrap().is_empty(), "{heard:?}");
    dsh.stop().await;
}

#[tokio::test]
async fn only_what_a_person_can_say_goes_in() {
    let lab = Lab::with_scripts(&json!([])).await;
    let (dsh, _events) = lab.hold().await;
    let message = |change: Value| {
        let mut message = json!({
            "messageId": "ask", "contextId": "default", "role": "ROLE_USER", "parts": [{ "text": "Hello" }],
        });
        let fields = message.as_object_mut().unwrap();
        fields.extend(change.as_object().unwrap().clone());
        json!({ "message": message })
    };
    let elsewhere = json!([{ "url": "https://example.com" }]);
    for (request, name) in [
        (json!({}), "InvalidParamsError"),
        (Value::Null, "InvalidParamsError"),
        (message(json!({ "messageId": "" })), "InvalidParamsError"),
        (
            message(json!({ "role": "ROLE_AGENT" })),
            "InvalidParamsError",
        ),
        (
            message(json!({ "contextId": "none" })),
            "InvalidParamsError",
        ),
        (
            message(json!({ "parts": [{ "text": " " }] })),
            "InvalidParamsError",
        ),
        (
            message(json!({ "parts": elsewhere })),
            "ContentTypeNotSupportedError",
        ),
        (message(json!({ "taskId": "task-1" })), "TaskNotFoundError"),
    ] {
        let refused: CallError = service::call(&dsh, "SendMessage", request)
            .await
            .unwrap_err();
        assert_eq!(refused.name(), name, "{refused}");
    }
    let said = timeline(&dsh, json!({ "spaceId": "default" })).await;
    assert_eq!(said.messages, []);
    dsh.stop().await;
}
