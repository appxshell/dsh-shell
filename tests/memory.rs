//! What agents remember: each keeps its own and has it again in later conversations, and the person reads, corrects and
//! deletes all of it. In a real dsh with our plugin.

use std::fs;

use crate::{
    contents::refused,
    lab::{Lab, PATIENCE, Session, texts},
    protocol::{call, hand, heard, read, say, text},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service,
};
use dsh_protocol::dsh::{ListMemoryResponse, Memory, SyncFrame, sync_frame::Payload};
use serde_json::{Value, json};
use tokio::time::timeout;

const SUPERAGENT: &str = "You are the SuperAgent";
const SHOP: &str = "You are the General Bot";
const MEMBER: &str = "You are the Researcher";

fn remember(place: &str, private: &str, words: &str) -> Value {
    let arguments = json!({ "where": place, "private": private, "text": words });
    call("remember", arguments)
}

fn words(memory: &Memory) -> Vec<&str> {
    memory.entries.iter().map(|entry| &*entry.text).collect()
}

async fn memories(dsh: &Dsh) -> Vec<Memory> {
    let listed: ListMemoryResponse = read(dsh, "ListMemory", json!({})).await;
    listed.memories
}

async fn of(dsh: &Dsh, card: &str) -> Memory {
    let listed: ListMemoryResponse = read(dsh, "ListMemory", json!({ "card": card })).await;
    listed.memories.into_iter().next().unwrap()
}

async fn changed(frames: &mut Subscription) -> Memory {
    let found = async {
        loop {
            let frame = frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            if let Some(Payload::Memory(memory)) = frame.payload {
                return memory;
            }
        }
    };
    timeout(PATIENCE, found).await.expect("nothing has changed")
}

#[tokio::test]
async fn the_superagent_remembers_the_person_and_the_person_has_the_last_word() {
    let lab = Lab::with_scripts(&json!([{ "who": SUPERAGENT, "steps": [
        { "answer": remember("own", "no", "Likes trains more than planes") },
        { "answer": remember("own", "yes", "Has a bad knee") },
        { "answer": remember("space", "no", "Nothing for here") },
        { "answer": say("Noted") },
        { "after": "Likes trains, and night trains most", "answer": say("By night train, then") },
        { "answer": remember("own", "asked", "Is allergic to peanuts") },
        { "answer": say("I will think of it") },
    ] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut space = lab.default_space(&dsh).await;
    assert_eq!(memories(&dsh).await, []);

    space.say(&dsh, "I like trains more than planes").await;
    let results = texts(&space.turn().await, "tool/result");
    assert!(results[1].contains("isn't kept unless"), "{results:?}");
    assert!(
        results[2].contains("You don't keep that memory"),
        "{results:?}"
    );
    let kept = changed(&mut frames).await;
    assert_eq!(kept.card, "superagent");
    assert_eq!(words(&kept), ["Likes trains more than planes"]);
    assert_eq!(memories(&dsh).await, std::slice::from_ref(&kept));

    // What the person corrects is what it goes by from then on.
    let request = json!({
        "card": "superagent", "entryId": kept.entries[0].id, "text": "Likes trains, and night trains\nmost",
    });
    let corrected: Memory = read(&dsh, "EditMemory", request).await;
    assert_eq!(words(&corrected), ["Likes trains, and night trains most"]);
    assert_eq!(changed(&mut frames).await, corrected);
    space.say(&dsh, "How do I get to Vienna?").await;
    let events = space.turn().await;
    assert_eq!(
        texts(&events, "assistant/message"),
        ["By night train, then"]
    );
    space.say(&dsh, "Remember that I can't have peanuts").await;
    space.turn().await;
    dsh.stop().await;

    // A file that the person can read and change too.
    let file = lab.dsh_folder().join("dsh-shell/memory/superagent.md");
    let kept = fs::read_to_string(&file).unwrap();
    assert_eq!(
        kept,
        "- Likes trains, and night trains most\n- Is allergic to peanuts\n"
    );
    fs::write(&file, format!("{kept}\nLives in Graz\n")).unwrap();

    let (dsh, _events) = lab.hold().await;
    let memory = of(&dsh, "superagent").await;
    assert_eq!(
        words(&memory)[1..],
        ["Is allergic to peanuts", "Lives in Graz"]
    );
    let ids: Vec<_> = memory.entries[..2].iter().map(|entry| &entry.id).collect();
    let request = json!({ "card": "superagent", "entryIds": ids });
    let left: Memory = read(&dsh, "DeleteMemory", request).await;
    assert_eq!(words(&left), ["Lives in Graz"]);
    dsh.stop().await;
}

#[tokio::test]
async fn a_bot_has_what_it_has_learned_in_every_space_and_a_space_keeps_its_notes() {
    let learned = "The ministry's own page is the one to trust";
    let lab = Lab::with_scripts(&json!([
        { "who": MEMBER, "steps": [
            { "answer": remember("own", "no", learned) },
            { "answer": remember("space", "no", "Not mine to write") },
            { "after": "You don't keep that memory", "answer": say("The visa is free") },
            { "after": learned, "answer": say("I asked the ministry") },
        ] },
        { "who": SHOP, "steps": [
            { "answer": hand("researcher-1", "Visa", "Does one need a visa?") },
            { "after": "The visa is free", "answer": remember("space", "no", "No visa is needed") },
            { "answer": say("No visa needed") },
            { "after": "No visa is needed", "answer": say("As I said, none") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let trip = lab.space_of(&dsh, "general").await;
    trip.say(&dsh, "Do I need a visa?").await;
    heard(&mut frames, |message| {
        text(&message.parts[0]) == "No visa needed"
    })
    .await;

    let notes = format!("space/{}", trip.id);
    let all = memories(&dsh).await;
    let all: Vec<_> = all.iter().map(|one| (&*one.card, words(one))).collect();
    assert_eq!(
        all,
        [
            ("bot/researcher", vec![learned]),
            (&*notes, vec!["No visa is needed"]),
        ]
    );

    // The same Bot somewhere else, and the same Space later.
    let mut other = lab.space_of(&dsh, "researcher").await;
    other.say(&dsh, "And for Japan?").await;
    let events = other.turn().await;
    assert_eq!(
        texts(&events, "assistant/message"),
        ["I asked the ministry"]
    );
    let mut trip = Session::follow(&dsh, &trip.id).await;
    trip.say(&dsh, "Are you sure?").await;
    let events = trip.turn().await;
    assert_eq!(texts(&events, "assistant/message"), ["As I said, none"]);

    // The notes go with their Space, and what the Bot has learned stays.
    let request = json!({ "request": { "sessionId": trip.id } });
    dsh.call("workspace/deleteSession", request).await.unwrap();
    let gone = async {
        while memories(&dsh).await.len() > 1 {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    };
    timeout(PATIENCE, gone).await.expect("the notes are kept");
    let file = format!("dsh-shell/memory/{notes}.md");
    assert!(!lab.dsh_folder().join(file).exists());
    dsh.stop().await;
}

#[tokio::test]
async fn only_what_fits_a_memory_is_kept() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    lab.default_space(&dsh).await;
    let keep = |card: &str, text: &str| json!({ "card": card, "text": text });
    for request in [
        keep("superagent", " \n "),
        keep("superagent", &"long ".repeat(101)),
        keep("bot/nobody", "Hello"),
        keep("space/default", "Hello"),
        keep("../../.credentials", "Hello"),
    ] {
        let (name, _) = refused(&dsh, "EditMemory", request).await;
        assert_eq!(name, "InvalidParamsError");
    }

    let entry = |number: usize| format!("{number:02} {}", "x".repeat(497));
    for number in 0..20 {
        let request = keep("bot/writer", &entry(number));
        let _: Memory = read(&dsh, "EditMemory", request).await;
    }
    let (name, why) = refused(&dsh, "EditMemory", keep("bot/writer", "One more")).await;
    assert_eq!(name, "InvalidParamsError");
    assert!(why.contains("has to go first"), "{why}");
    // The same again is the same.
    let again: Memory = read(&dsh, "EditMemory", keep("bot/writer", &entry(0))).await;
    assert_eq!(again.entries.len(), 20);
    dsh.stop().await;
}
