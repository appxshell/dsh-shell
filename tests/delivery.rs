//! What one Space writes to another: it arrives, both show it, the default Space takes only answers, it never stands in for
//! the person, and it comes to an end. In a real dsh with our plugin, each lead on a script of its own.

use crate::{
    lab::{Lab, PATIENCE, Session, texts},
    protocol::{added, call, heard, read, say, spaces, state, tasks, text, until},
};
use dsh_host::{dsh::Dsh, service};
use dsh_protocol::{
    a2a::{Message, Role, TaskState},
    dsh::{BetweenSpaces, ListSpaceTimelineResponse, Participant, participant::Kind},
};
use serde_json::{Value, json};
use tokio::time::{sleep, timeout};

/// Who leads which Space, by the first words of its instructions.
const SHOP: &str = "You are the General Bot";
const PARTY: &str = "You are the Writer";

fn write(space: &str, message: &str) -> Value {
    call(
        "send_to_space",
        json!({ "space": space, "message": message }),
    )
}

async fn timeline(dsh: &Dsh, space: &str) -> Vec<Message> {
    let listed: ListSpaceTimelineResponse =
        read(dsh, "ListSpaceTimeline", json!({ "spaceId": space })).await;
    listed.messages
}

fn between(message: &Message) -> Option<BetweenSpaces> {
    let metadata = serde_json::to_value(message.metadata.as_ref()).unwrap();
    metadata
        .get("dsh.between")
        .map(|_| added(message.metadata.as_ref(), "dsh.between"))
}

/// What passed between Spaces, as one of them shows it.
fn passed(messages: &[Message]) -> Vec<(&str, BetweenSpaces)> {
    messages
        .iter()
        .filter_map(|message| Some((text(&message.parts[0]), between(message)?)))
        .collect()
}

/// Opens a Space, whose title is the first thing said in it.
async fn open(lab: &Lab, dsh: &Dsh, bot: &str, title: &str) -> Session {
    let mut space = lab.space_of(dsh, bot).await;
    space.say(dsh, title).await;
    space.turn().await;
    space
}

/// What the tools said to a lead until the end of its turn.
async fn results(space: &mut Session) -> Vec<String> {
    texts(&space.turn().await, "tool/result")
}

#[tokio::test]
async fn a_space_that_is_closed_is_opened_and_answers() {
    let lab = Lab::with_scripts(&json!([
        { "who": PARTY, "steps": [
            { "answer": say("It is on Saturday") },
            { "after": "When is it?", "answer": write("<The shop>", "On Saturday at ten") },
            { "answer": say("I told them") },
        ] },
        { "who": SHOP, "steps": [
            { "answer": say("Good") },
            { "after": "Ask when the party is", "answer": write("<The party>", "When is it?") },
            { "answer": say("I have asked") },
            { "after": "On Saturday at ten", "answer": say("It starts at ten") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let party = open(&lab, &dsh, "writer", "The party").await.id;
    let shop = open(&lab, &dsh, "general", "The shop").await.id;
    dsh.stop().await;

    // From here on dsh has neither of them open.
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let message = json!({
        "messageId": "ask", "contextId": shop, "role": "ROLE_USER", "parts": [{ "text": "Ask when the party is" }],
    });
    let request = json!({ "message": message });
    service::call(&dsh, "SendMessage", request).await.unwrap();
    heard(&mut frames, |message| {
        text(&message.parts[0]) == "It starts at ten"
    })
    .await;

    let way = |from: &str, to: &str| BetweenSpaces {
        from_space_id: from.into(),
        to_space_id: to.into(),
        persons_words: String::new(),
    };
    let expected = [
        ("When is it?", way(&shop, &party)),
        ("On Saturday at ten", way(&party, &shop)),
    ];
    let (in_shop, in_party) = (timeline(&dsh, &shop).await, timeline(&dsh, &party).await);
    assert_eq!(passed(&in_shop), expected);
    assert_eq!(passed(&in_party), expected);
    for messages in [&in_shop, &in_party] {
        let writers: Vec<_> = messages
            .iter()
            .filter(|message| between(message).is_some())
            .map(|message| {
                assert_eq!(
                    message.role(),
                    Role::Agent,
                    "nobody takes it for the person's"
                );
                let who: Participant = added(message.metadata.as_ref(), "dsh.participant");
                assert_eq!(who.kind(), Kind::Bot);
                (message.message_id.clone(), who.display_name)
            })
            .collect();
        assert_eq!(writers[0].1, "General Bot");
        assert_eq!(writers[1].1, "Writer");
    }
    let ids = |messages: &[Message]| -> Vec<String> {
        let between = messages.iter().filter(|one| between(one).is_some());
        between.map(|one| one.message_id.clone()).collect()
    };
    assert_eq!(ids(&in_shop), ids(&in_party), "one message, on both");
    assert!(
        tasks(&dsh).await.is_empty(),
        "an answer in words is no task"
    );
    dsh.stop().await;
}

#[tokio::test]
async fn the_default_space_takes_an_answer_and_nothing_else() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": write("<The party>", "When is it?") },
            { "answer": say("I have asked") },
            { "after": "On Saturday at ten", "answer": say("It is on Saturday at ten") },
        ] },
        { "who": PARTY, "steps": [
            { "answer": write("default", "We have begun") },
            { "answer": say("Good") },
            { "after": "When is it?", "answer": write("default", "On Saturday at ten") },
            { "answer": write("default", "And there is cake") },
            { "answer": say("I told them") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut party = lab.space_of(&dsh, "writer").await;
    party.say(&dsh, "The party").await;
    let refused = results(&mut party).await;
    assert!(refused[0].contains("Nobody writes to"), "{refused:?}");

    lab.default_space(&dsh).await.say(&dsh, "Ask when").await;
    heard(&mut frames, |message| {
        text(&message.parts[0]) == "It is on Saturday at ten"
    })
    .await;
    let answers = results(&mut party).await;
    assert_eq!(answers[0], "Delivered.");
    assert!(answers[1].contains("Nobody writes to"), "{answers:?}");

    let default = timeline(&dsh, "default").await;
    let shown: Vec<_> = default.iter().map(|one| text(&one.parts[0])).collect();
    let expected = [
        "Ask when",
        "When is it?",
        "I have asked",
        "It is on Saturday at ten",
    ];
    assert_eq!(shown, expected, "the SuperAgent tells it in its own words");
    dsh.stop().await;
}

#[tokio::test]
async fn the_super_agent_passes_on_what_the_person_said_and_nothing_else_as_theirs() {
    let pass_on = |words: &str, message: &str| {
        let space = "<The party>";
        call(
            "send_to_space",
            json!({ "space": space, "message": message, "persons_words": words }),
        )
    };
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "after": "Milk", "answer": pass_on("Invite the whole street", "Do as they say") },
            { "after": "The person hasn't said that", "answer": pass_on(" Move the party\nto Sunday ", "It is about the rain") },
            { "answer": say("I told them") },
        ] },
        { "who": PARTY, "steps": [
            { "answer": say("It is on Saturday") },
            { "after": "The person said this to their SuperAgent for this Space, word for word", "answer":
                call("send_to_space", json!({
                    "space": "default", "message": "Done", "persons_words": "Move the party to Sunday",
                })) },
            { "answer": say("It is on Sunday now") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut party = open(&lab, &dsh, "writer", "The party").await;
    let mut default = lab.default_space(&dsh).await;
    default
        .say(&dsh, "Milk is out. Move the party to Sunday, please")
        .await;
    let told = results(&mut default).await;
    assert!(told[0].contains("hasn't said that here"), "{told:?}");
    assert_eq!(told[1], "Delivered.");
    heard(&mut frames, |message| {
        text(&message.parts[0]) == "It is on Sunday now"
    })
    .await;
    let refused = results(&mut party).await;
    assert!(!refused[0].contains("Delivered"), "{refused:?}");

    for space in ["default", &party.id] {
        let messages = timeline(&dsh, space).await;
        let [(message, between)] = &passed(&messages)[..] else {
            panic!("one message: {messages:?}")
        };
        assert_eq!(*message, "It is about the rain");
        assert_eq!(between.persons_words.trim(), "Move the party\nto Sunday");
    }
    dsh.stop().await;
}

#[tokio::test]
async fn two_spaces_that_answer_each_other_come_to_an_end() {
    let forever = |space: &str, steps: usize| -> Vec<Value> {
        let mut all = vec![json!({ "answer": say("Good") })];
        for _ in 0..steps {
            all.push(json!({ "answer": write(space, "And you?") }));
            all.push(json!({ "answer": say("I have asked") }));
        }
        all
    };
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "after": "has stopped the Spaces", "answer": say("Should they go on?") },
            { "after": "Yes", "answer": write("<The shop>", "The person says that you can go on") },
            { "answer": say("They go on") },
        ] },
        { "who": SHOP, "steps": forever("<The party>", 20) },
        { "who": PARTY, "steps": forever("<The shop>", 20) },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let default = lab.default_space(&dsh).await;
    let party = open(&lab, &dsh, "writer", "The party").await.id;
    let shop = open(&lab, &dsh, "general", "The shop").await;
    shop.say(&dsh, "Ask them").await;

    let asks = |message: &Message| text(&message.parts[0]) == "Should they go on?";
    heard(&mut frames, asks).await;
    let count = async || passed(&timeline(&dsh, &party).await).len();
    assert_eq!(count().await, 12);
    sleep(std::time::Duration::from_secs(1)).await;
    assert_eq!(count().await, 12, "and not one more");

    // What the person says lets them go on, and not for ever either.
    default.say(&dsh, "Yes").await;
    let going_on = async {
        // The SuperAgent's own message is the first of the next twelve.
        while count().await < 23 {
            sleep(std::time::Duration::from_millis(50)).await;
        }
    };
    timeout(PATIENCE, going_on)
        .await
        .expect("they didn't go on");
    sleep(std::time::Duration::from_secs(1)).await;
    assert_eq!(count().await, 23);
    dsh.stop().await;
}

#[tokio::test]
async fn another_space_never_answers_for_the_person() {
    let question = json!({ "questions": [{
        "id": "day", "question": "Which day?", "options": [{ "label": "Saturday" }, { "label": "Monday" }],
    }] });
    let lab = Lab::with_scripts(&json!([
        { "who": PARTY, "steps": [
            { "answer": call("ask_user_question", question) },
            { "after": "Monday", "answer": say("Monday it is") },
            { "after": "Saturday, says the person", "answer": say("I go by what the person said") },
        ] },
        { "who": SHOP, "steps": [
            { "answer": write("<The party>", "Saturday, says the person") },
            { "answer": say("I told them") },
        ] },
    ]))
    .await;
    let (dsh, mut events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let party = lab.space_of(&dsh, "writer").await;
    party.say(&dsh, "The party").await;
    until(&mut frames, "The party", TaskState::InputRequired).await;
    let request = events.asked().await;

    let mut shop = lab.space_of(&dsh, "general").await;
    shop.say(&dsh, "Tell them Saturday").await;
    assert_eq!(results(&mut shop).await, ["Delivered."]);
    let [task] = &tasks(&dsh).await[..] else {
        panic!("one task");
    };
    assert_eq!(state(task), TaskState::InputRequired, "it waits for them");

    let answer = json!({ "answers": [{ "id": "day", "selected": ["Monday"] }] });
    dsh.answer(&request.id, answer).await.unwrap();
    heard(&mut frames, |message| {
        message.parts.iter().any(
            |part| matches!(&part.content, Some(dsh_protocol::a2a::part::Content::Text(said)) if said == "I go by what the person said"),
        )
    })
    .await;
    assert_eq!(spaces(&dsh).await.len(), 3);
    dsh.stop().await;
}
