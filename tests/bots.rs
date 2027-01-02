//! The Bots that the person makes: drafted with the SuperAgent or not, they are saved, work like the others, change, and can
//! be put away. In a real dsh with our plugin, each agent on a script of its own.

use crate::{
    contents::refused,
    lab::{Lab, PATIENCE, texts},
    protocol::{added, call, details, hand, heard, read, say, spaces, until},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service,
};
use dsh_protocol::{
    a2a::TaskState,
    dsh::{Bot, BotDraft, Bots, Space, SyncFrame, sync_frame::Payload},
};
use serde_json::{Value, json};
use tokio::time::timeout;

const COOK: &str = "bot0c00c00c";

async fn all(dsh: &Dsh) -> Vec<Bot> {
    let listed: Bots = read(dsh, "ListBots", json!({})).await;
    listed.bots
}

fn name(bot: &Bot) -> &str {
    &bot.card.as_ref().unwrap().name
}

fn cook(covers: &str, instructions: &str) -> Value {
    json!({ "botId": COOK, "name": "Cook", "covers": covers, "instructions": instructions })
}

/// The Bots as `Sync` next tells of them.
async fn told(frames: &mut Subscription) -> Vec<Bot> {
    let found = async {
        loop {
            let frame = frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            if let Some(Payload::Bots(Bots { bots })) = frame.payload {
                return bots;
            }
        }
    };
    timeout(PATIENCE, found).await.expect("nobody told of it")
}

#[tokio::test]
async fn the_superagent_drafts_one_and_hands_it_work_once_it_is_saved() {
    let draft = json!({
        "name": "Cook", "covers": "What to eat",
        "examples": ["A dinner for two"], "instructions": "Nothing with meat",
    });
    let given =
        |covers: &str| format!("- Cook: {covers}. `agent_preset`: \\\"dsh-shell-bot-{COOK}\\\"");
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": call("draft_bot", draft.clone()) },
            { "after": "The person sees the draft now", "answer": say("Look it over") },
            { "after": given("What to eat"), "answer": hand(&format!("{COOK}-1"), "Dinner", "Find a dinner") },
            { "answer": say("The Cook is on it") },
            { "after": "Soup", "answer": say("How about soup?") },
        ] },
        { "who": "You are Cook, a Bot of DSH Shell that the person has made. Your field: What to eat\\n\\nHow the person wants you to work:\\n\\nNo {{meat}}",
          "tools": ["edit", "forget", "glob", "grep", "read", "remember", "web_fetch", "web_search", "write"],
          "steps": [{ "answer": say("Soup") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut space = lab.default_space(&dsh).await;
    space.say(&dsh, "Make me a Bot for dinners").await;
    let message = heard(&mut frames, |message| {
        message
            .metadata
            .as_ref()
            .is_some_and(|added| added.fields.contains_key("dsh.bot_draft"))
    })
    .await;
    let drafted: BotDraft = added(message.metadata.as_ref(), "dsh.bot_draft");
    assert_eq!(drafted.name, "Cook");
    assert_eq!(drafted.examples, ["A dinner for two"]);
    assert_eq!(
        texts(&space.turn().await, "assistant/message"),
        ["Look it over"]
    );
    // There is none until the person wants it.
    assert!(all(&dsh).await.iter().all(|bot| bot.built_in));

    let saved: Bot = read(&dsh, "SaveBot", cook("What to eat", "No {{meat}}")).await;
    assert_eq!((&*saved.id, saved.built_in), (COOK, false));
    assert_eq!(told(&mut frames).await, all(&dsh).await);
    space.say(&dsh, "What is for dinner?").await;
    let (_, task) = until(&mut frames, "Dinner", TaskState::Completed).await;
    assert_eq!(details(&task).bot_id, COOK);
    dsh.stop().await;
}

#[tokio::test]
async fn it_leads_a_space_goes_by_what_it_is_told_now_and_is_there_after_a_restart() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are Cook", "steps": [
            { "answer": say("Soup") },
            { "after": "Write in rhymes", "answer": say("Soup in a loop") },
            { "answer": say("Still here, my dear") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let saved: Bot = read(&dsh, "SaveBot", cook("What to eat", "")).await;
    let asked = json!({ "title": "Dinners", "purpose": "Find dinners", "leadBotId": COOK });
    let made: Space = read(&dsh, "CreateSpace", asked.clone()).await;
    assert_eq!(made.lead_bot_id, COOK);
    let says = async |frames: &mut Subscription, words: &str| {
        heard(frames, |message| {
            crate::protocol::text(&message.parts[0]) == words
        })
        .await;
    };
    says(&mut frames, "Soup").await;

    let speak = async |dsh: &Dsh, id: &str| {
        let message = json!({
            "messageId": id, "contextId": made.id, "role": "ROLE_USER", "parts": [{ "text": "And then?" }],
        });
        service::call(dsh, "SendMessage", json!({ "message": message }))
            .await
            .unwrap();
    };
    let changed: Bot = read(&dsh, "SaveBot", cook("What to eat", "Write in rhymes")).await;
    assert_eq!(changed.instructions, "Write in rhymes");
    speak(&dsh, "then").await;
    says(&mut frames, "Soup in a loop").await;

    // Nobody can pick it any more, and it goes on where it is.
    let away = json!({ "botId": COOK, "archived": true });
    let archived: Bot = read(&dsh, "ArchiveBot", away.clone()).await;
    assert!(archived.archived);
    let (refusal, _) = refused(&dsh, "CreateSpace", asked).await;
    assert_eq!(refusal, "InvalidParamsError");
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let bots = all(&dsh).await;
    let there = bots.iter().find(|bot| bot.id == saved.id).unwrap();
    assert_eq!(*there, archived);
    assert!(
        spaces(&dsh)
            .await
            .iter()
            .any(|space| space.lead_bot_id == COOK)
    );
    let mut frames = service::sync(&dsh).await.unwrap();
    speak(&dsh, "still").await;
    says(&mut frames, "Still here, my dear").await;

    let built_in = bots.iter().find(|bot| bot.built_in).unwrap();
    let edit = json!({ "botId": built_in.id, "name": "Mine", "covers": "All" });
    let taken = json!({ "name": name(built_in), "covers": "All" });
    for (method, request) in [
        ("SaveBot", edit),
        ("SaveBot", taken),
        ("SaveBot", json!({ "name": "Nothing" })),
        (
            "ArchiveBot",
            json!({ "botId": built_in.id, "archived": true }),
        ),
        ("ArchiveBot", json!({ "botId": "nobody", "archived": true })),
    ] {
        let (refusal, _) = refused(&dsh, method, request).await;
        assert_eq!(refusal, "InvalidParamsError");
    }
    dsh.stop().await;
}
