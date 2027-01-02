//! A person writes to a member of a Space themselves, by naming it. It answers them in the Space's conversation, and the lead
//! knows of it. In a real dsh with our plugin, each agent on a script of its own.

use crate::{
    contents::refused,
    lab::Lab,
    protocol::{added, heard, read, say, spaces, tasks, text, until},
};
use dsh_host::{dsh::Dsh, service};
use dsh_protocol::{
    a2a::{Message, TaskState},
    dsh::{ListSpaceTimelineResponse, Participant, Space},
};
use serde_json::{Value, json};

const PURPOSE: &str = "A party in our street";

fn mentions(space: &str, words: &str, bots: &[&str]) -> Value {
    json!({ "message": {
        "messageId": words, "contextId": space, "role": "ROLE_USER", "parts": [{ "text": words }],
        "metadata": { "dsh.mentions": { "botIds": bots } },
    } })
}

async fn write(dsh: &Dsh, space: &str, words: &str, bots: &[&str]) {
    service::call(dsh, "SendMessage", mentions(space, words, bots))
        .await
        .unwrap();
}

fn says(words: &str) -> impl Fn(&Message) -> bool {
    move |message| text(&message.parts[0]) == words
}

/// Who said what in the Space. The person has no name.
async fn said(dsh: &Dsh, space: &str) -> Vec<(String, String)> {
    let request = json!({ "spaceId": space });
    let said: ListSpaceTimelineResponse = read(dsh, "ListSpaceTimeline", request).await;
    let line = |message: &Message| {
        let who: Participant = added(message.metadata.as_ref(), "dsh.participant");
        (who.display_name, text(&message.parts[0]).to_owned())
    };
    said.messages.iter().map(line).collect()
}

#[tokio::test]
async fn whom_the_person_names_answers_them() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the General Bot", "steps": [
            { "after": PURPOSE, "answer": say("When is it?") },
            // It hears what was said and what came of it, and has nothing to add.
            { "after": "reads what Writer answers", "answer": say("-") },
            { "after": "Dear neighbours, in short", "answer": say("- Then I send it") },
            { "after": "And thanks", "answer": say("Gladly") },
        ] },
        { "who": "You are the Writer", "steps": [
            { "after": "When is it?", "answer": say("Dear neighbours") },
            { "after": "@Writer Shorter", "answer": say("Dear neighbours, in short") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let request = json!({ "title": "Party", "purpose": PURPOSE });
    let space: Space = read(&dsh, "CreateSpace", request).await;
    heard(&mut frames, says("When is it?")).await;

    let asked = "@Writer An invitation, please";
    write(&dsh, &space.id, asked, &["writer"]).await;
    // An app that lost the answer to the call sends the same message again.
    write(&dsh, &space.id, asked, &["writer"]).await;
    let answer = heard(&mut frames, says("Dear neighbours")).await;
    assert_eq!(answer.context_id, space.id);
    until(&mut frames, asked, TaskState::Completed).await;
    let lines = |lines: &[(&str, &str)]| -> Vec<(String, String)> {
        let line = |(who, what): &(&str, &str)| ((*who).into(), (*what).into());
        lines.iter().map(line).collect()
    };
    let before = [
        ("", PURPOSE),
        ("General Bot", "When is it?"),
        ("", asked),
        ("Writer", "Dear neighbours"),
    ];
    assert_eq!(said(&dsh, &space.id).await, lines(&before));
    assert_eq!(spaces(&dsh).await[1].member_bot_ids, ["writer"]);
    dsh.stop().await;

    // All of it is there after the next start, and the same Writer goes on with it.
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    assert_eq!(said(&dsh, &space.id).await, lines(&before));
    write(&dsh, &space.id, "@Writer Shorter", &["writer"]).await;
    heard(&mut frames, says("Dear neighbours, in short")).await;
    heard(&mut frames, says("- Then I send it")).await;
    until(&mut frames, "@Writer Shorter", TaskState::Completed).await;
    assert_eq!(tasks(&dsh).await.len(), 2);

    // The lead is written to like ever, by its name or without one.
    write(&dsh, &space.id, "@General Bot And thanks", &["general"]).await;
    heard(&mut frames, says("Gladly")).await;
    let all = said(&dsh, &space.id).await;
    assert_eq!(all[..4], lines(&before));
    assert_eq!(all.len(), 9, "{all:?}");
    dsh.stop().await;
}

#[tokio::test]
async fn in_the_default_space_the_superagent_hears_it() {
    let lab = Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "after": "@Writer An invitation", "answer": say("The Writer is on it") },
    ] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    write(&dsh, "default", "@Writer An invitation", &["writer"]).await;
    heard(&mut frames, says("The Writer is on it")).await;
    let (refusal, _) = refused(&dsh, "SendMessage", mentions("default", "Hi", &["nobody"])).await;
    assert_eq!(refusal, "InvalidParamsError");
    dsh.stop().await;
}
