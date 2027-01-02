//! What a person changes in a Space that is there: its name, its folders and its members. And they put it away and take
//! it out again. In a real dsh with our plugin, each agent on a script of its own.

use crate::{
    contents::refused,
    lab::{Lab, texts},
    new_space::{folder, said, says, speak, title},
    protocol::{call, heard, read, say, spaces, state, tasks, until},
};
use dsh_host::{dsh::Dsh, service};
use dsh_protocol::{
    a2a::TaskState,
    dsh::{Schedule, Schedules, Space, schedule::State},
};
use serde_json::{Value, json};

const GENERAL: &str = "You are the General Bot";

async fn make(dsh: &Dsh, more: Value) -> Space {
    let mut request = json!({ "title": "The shop", "purpose": "Open the shop" });
    let fields = request.as_object_mut().unwrap();
    fields.extend(more.as_object().unwrap().clone());
    read(dsh, "CreateSpace", request).await
}

async fn change(dsh: &Dsh, Space { id, .. }: &Space, change: Value) -> Space {
    let mut request = json!({ "spaceId": id });
    let fields = request.as_object_mut().unwrap();
    fields.extend(change.as_object().unwrap().clone());
    read(dsh, "UpdateSpace", request).await
}

fn titles(space: &Space) -> Vec<&str> {
    let folders = space.folders.iter();
    folders.map(|folder| folder.title.as_str()).collect()
}

#[tokio::test]
async fn a_bot_is_taken_out_and_put_in_again() {
    let ask = |words: &str| {
        call(
            "send_message",
            json!({ "agent": "researcher", "message": words }),
        )
    };
    let lab = Lab::with_scripts(&json!([
        { "who": GENERAL, "steps": [
            { "after": "`name`: researcher.", "answer": ask("Look it up") },
            { "after": "From ten", "answer": say("It opens at ten") },
            { "after": "Ask again", "answer": ask("And Sunday?") },
            { "after": "The person has taken the Researcher out", "answer": say("Nobody is there to ask") },
            { "after": "Now ask", "answer": ask("And on Sunday?") },
            { "after": "Closed then", "answer": say("Closed on Sundays") },
        ] },
        { "who": "You are the Researcher", "steps": [
            { "after": "Look it up", "answer": say("From ten") },
            // It knows what it has done before.
            { "after": "And on Sunday?", "answer": say("Closed then") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let shop = make(&dsh, json!({ "memberBotIds": ["researcher"] })).await;
    heard(&mut frames, says("It opens at ten")).await;

    let member = |bot: &str| json!({ "spaceId": shop.id, "botId": bot });
    let without: Space = read(&dsh, "RemoveMember", member("researcher")).await;
    assert!(without.member_bot_ids.is_empty());
    speak(&dsh, &shop.id, "Ask again").await;
    heard(&mut frames, says("Nobody is there to ask")).await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    assert!(spaces(&dsh).await[1].member_bot_ids.is_empty());
    let with: Space = read(&dsh, "AddMember", member("researcher")).await;
    assert_eq!(with.member_bot_ids, ["researcher"]);
    let twice: Space = read(&dsh, "AddMember", member("researcher")).await;
    assert_eq!(twice, with);
    speak(&dsh, &shop.id, "Now ask").await;
    heard(&mut frames, says("Closed on Sundays")).await;

    let both: Space = read(&dsh, "AddMember", member("writer")).await;
    assert_eq!(both.member_bot_ids, ["researcher", "writer"]);
    for bot in ["general", "nobody"] {
        let (name, _) = refused(&dsh, "AddMember", member(bot)).await;
        assert_eq!(name, "InvalidParamsError", "{bot}");
    }
    dsh.stop().await;
}

#[tokio::test]
async fn it_gets_another_name_and_other_folders() {
    let (_first, first) = folder("hours.txt", "Open from ten");
    let (_second, second) = folder("prices.txt", "Bread: 3");
    let look = |path: &std::path::Path| call("read", json!({ "file_path": path }));
    let lab = Lab::with_scripts(&json!([
        { "who": GENERAL, "steps": [
            { "answer": say("Good") },
            // Without a place, it looks in the main folder.
            { "after": "What does it cost?", "answer": call("glob", json!({ "pattern": "*.txt" })) },
            { "after": "prices.txt", "answer": look(&first.join("hours.txt")) },
            { "after": "Open from ten", "answer": say("Bread is 3") },
            { "after": "And the hours?", "answer": look(&first.join("hours.txt")) },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let shop = make(&dsh, json!({ "folders": [{ "path": first }] })).await;
    heard(&mut frames, says("Good")).await;

    let folders = json!({ "folders": [{ "path": second }, { "id": shop.folders[0].id }] });
    let now = change(
        &dsh,
        &shop,
        json!({ "title": " The bakery ", "folders": folders }),
    )
    .await;
    assert_eq!(now.title, "The bakery");
    assert_eq!(titles(&now), [title(&second), title(&first)]);
    assert_eq!(spaces(&dsh).await[1], now);
    speak(&dsh, &shop.id, "What does it cost?").await;
    heard(&mut frames, says("Bread is 3")).await;

    // The name alone leaves the folders alone.
    let renamed = change(&dsh, &shop, json!({ "title": "The shop" })).await;
    assert_eq!(titles(&renamed), titles(&now));

    // What is no longer there takes the person's leave again, as all else on the computer does.
    let none = change(&dsh, &shop, json!({ "folders": {} })).await;
    assert!(none.folders.is_empty());
    speak(&dsh, &shop.id, "And the hours?").await;
    until(&mut frames, "And the hours?", TaskState::InputRequired).await;
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    assert_eq!(spaces(&dsh).await[1], none);
    for (field, value, expected) in [
        ("title", json!(""), "InvalidParamsError"),
        (
            "folders",
            json!({ "folders": [{ "path": "/" }] }),
            "dshFolderNotAllowedError",
        ),
        (
            "folders",
            json!({ "folders": [{ "id": "none" }] }),
            "InvalidParamsError",
        ),
    ] {
        let mut request = json!({ "spaceId": shop.id });
        request[field] = value;
        let (name, _) = refused(&dsh, "UpdateSpace", request).await;
        assert_eq!(name, expected, "{field}");
    }
    assert_eq!(spaces(&dsh).await[1], none);
    dsh.stop().await;
}

#[tokio::test]
async fn it_is_put_away_and_taken_out_again() {
    let (_folder, path) = folder("diary.txt", "Nobody's business");
    let lab = Lab::with_scripts(&json!([
        { "who": GENERAL, "steps": [
            { "answer": call("read", json!({ "file_path": path.join("diary.txt") })) },
            { "after": "Here again", "answer": say("Welcome back") },
        ] },
        { "who": "You are the Writer", "steps": [
            { "answer": call("send_to_space", json!({ "space": "<The shop>", "message": "Hello" })) },
            { "answer": say("The shop is closed") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let shop = make(&dsh, json!({})).await;
    until(&mut frames, "Open the shop", TaskState::InputRequired).await;
    let daily = json!({ "repeat": "REPEAT_DAILY", "time": "08:00", "timeZone": "Asia/Shanghai" });
    let request = json!({ "spaceId": shop.id, "title": "Open up", "instruction": "Open up", "timing": daily });
    let schedule: Schedule = read(&dsh, "CreateSchedule", request.clone()).await;

    // What it was at ends with it, and what it asked.
    let away = change(&dsh, &shop, json!({ "archived": true })).await;
    assert!(away.archived);
    until(&mut frames, "Open the shop", TaskState::Canceled).await;
    dsh.stop().await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    assert_eq!(spaces(&dsh).await[1], away);
    assert_eq!(state(&tasks(&dsh).await[0]), TaskState::Canceled);

    // It does nothing at set times, and can take that up again later.
    let listed: Schedules = read(&dsh, "ListSchedules", json!({})).await;
    assert_eq!(listed.schedules[0].id, schedule.id);
    assert_eq!(listed.schedules[0].state(), State::Paused);

    // Nothing gets in, and all that was said can still be read.
    let message = json!({
        "messageId": "one", "contextId": shop.id, "role": "ROLE_USER", "parts": [{ "text": "Hello?" }],
    });
    for (method, request) in [
        ("CreateSchedule", request),
        (
            "UpdateSchedule",
            json!({ "scheduleId": schedule.id, "paused": false }),
        ),
        ("RunSchedule", json!({ "scheduleId": schedule.id })),
        (
            "RemoveSkill",
            json!({ "spaceId": shop.id, "skillId": "none" }),
        ),
        ("SendMessage", json!({ "message": message })),
        (
            "UpdateSpace",
            json!({ "spaceId": shop.id, "title": "Another" }),
        ),
        (
            "AddMember",
            json!({ "spaceId": shop.id, "botId": "writer" }),
        ),
        (
            "RemoveMember",
            json!({ "spaceId": shop.id, "botId": "writer" }),
        ),
        (
            "UpdateSpace",
            json!({ "spaceId": "default", "archived": true }),
        ),
        (
            "UpdateSpace",
            json!({ "spaceId": "default", "title": "Mine" }),
        ),
        (
            "AddMember",
            json!({ "spaceId": "default", "botId": "writer" }),
        ),
    ] {
        let (name, _) = refused(&dsh, method, request.clone()).await;
        assert_eq!(name, "UnsupportedOperationError", "{method} {request}");
    }
    assert_eq!(said(&dsh, &shop.id).await[0], "Open the shop");
    let mut sign = lab.space_of(&dsh, "writer").await;
    sign.say(&dsh, "Say hello to the shop").await;
    let told = texts(&sign.turn().await, "tool/result");
    assert!(told[0].contains("no Space"), "{told:?}");

    let back = change(&dsh, &shop, json!({ "archived": false })).await;
    assert!(!back.archived);
    let request = json!({ "scheduleId": schedule.id, "paused": false });
    let again: Schedule = read(&dsh, "UpdateSchedule", request).await;
    assert_eq!(again.state(), State::Active);
    speak(&dsh, &shop.id, "Here again").await;
    heard(&mut frames, says("Welcome back")).await;

    // The same when it is done in dsh's own interface. The turn may have a moment to go after its last words.
    let id = &shop.id;
    for (method, request, archived) in [
        (
            "archiveSession",
            json!({ "sessionId": id, "stopActivity": true }),
            true,
        ),
        ("unarchiveSession", json!({ "sessionId": id }), false),
    ] {
        let request = json!({ "request": request });
        let method = format!("workspace/{method}");
        dsh.call(&method, request).await.unwrap();
        let listed = spaces(&dsh).await;
        let found = listed.iter().find(|space| space.id == shop.id).unwrap();
        assert_eq!(found.archived, archived);
    }
    dsh.stop().await;
}
