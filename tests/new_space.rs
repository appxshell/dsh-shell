//! A person makes a Space with a name and what it is for, and with the lead, the members and the folders they pick. Then
//! its lead gets to work at once. In a real dsh with our plugin, each agent on a script of its own.

use std::{fs, path::PathBuf};

use crate::{
    contents::refused,
    decisions::{decisions, reply},
    lab::{Lab, Session, texts},
    protocol::{call, hand, heard, read, say, spaces, tasks, text, until},
};
use dsh_host::{dsh::Dsh, service};
use dsh_protocol::{
    a2a::{Message, Part, TaskState},
    dsh::{ListSpaceTimelineResponse, Space, SpaceContents},
};
use serde_json::{Value, json};
use tempfile::TempDir;

const PURPOSE: &str = "Open the shop on Saturday";

/// A folder of the person's with a file in it. Not in the system's for temporary files, where anyone may look.
pub fn folder(file: &str, words: &str) -> (TempDir, PathBuf) {
    let folder = tempfile::tempdir_in(env!("CARGO_TARGET_TMPDIR")).unwrap();
    let path = fs::canonicalize(folder.path()).unwrap();
    fs::write(path.join(file), words).unwrap();
    (folder, path)
}

/// What the folder is called for the person.
pub fn title(path: &std::path::Path) -> &str {
    path.file_name().unwrap().to_str().unwrap()
}

pub async fn speak(dsh: &Dsh, space: &str, words: &str) {
    let message = json!({
        "messageId": words, "contextId": space, "role": "ROLE_USER", "parts": [{ "text": words }],
    });
    service::call(dsh, "SendMessage", json!({ "message": message }))
        .await
        .unwrap();
}

pub async fn said(dsh: &Dsh, space: &str) -> Vec<String> {
    let request = json!({ "spaceId": space });
    let said: ListSpaceTimelineResponse = read(dsh, "ListSpaceTimeline", request).await;
    let texts = said.messages.iter().flat_map(|message| &message.parts);
    texts.map(text).map(String::from).collect()
}

pub fn says(words: &str) -> impl Fn(&Message) -> bool {
    move |message| {
        message
            .parts
            .iter()
            .map(text as fn(&Part) -> &str)
            .eq([words])
    }
}

#[tokio::test]
async fn a_name_and_what_it_is_for_are_enough() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the General Bot", "steps": [
            { "after": PURPOSE, "answer": say("First the opening hours, then the sign") },
            { "after": "Go on", "answer": hand("researcher-1", "Opening hours", "Find out when it may open") },
            { "after": "From ten", "answer": say("You may open at ten") },
            { "after": "And Sunday?", "answer": call("skill", json!({ "name": "sundays" })) },
            { "after": "Closed on Sundays", "answer": say("Closed then") },
        ] },
        { "who": "You are the Researcher", "steps": [{ "answer": say("From ten") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let request = json!({ "title": "  The shop ", "purpose": PURPOSE });
    let made: Space = read(&dsh, "CreateSpace", request.clone()).await;
    assert_eq!(made.title, "The shop");
    assert_eq!(made.lead_bot_id, "general");
    assert!(made.member_bot_ids.is_empty() && made.folders.is_empty());
    heard(&mut frames, says("First the opening hours, then the sign")).await;
    assert_eq!(
        said(&dsh, &made.id).await,
        [PURPOSE, "First the opening hours, then the sign"]
    );
    assert!(
        tasks(&dsh).await.is_empty(),
        "so far it took no more than an answer"
    );

    // Whom the lead brings in is a member from then on.
    speak(&dsh, &made.id, "Go on").await;
    heard(&mut frames, says("You may open at ten")).await;
    let [_, now] = &spaces(&dsh).await[..] else {
        panic!("there are two Spaces")
    };
    assert_eq!(now.member_bot_ids, ["researcher"]);

    // Another with the same name is another Space.
    let other: Space = read(&dsh, "CreateSpace", request).await;
    assert_ne!(other.id, made.id);
    dsh.stop().await;

    // It is there after dsh has started again, and takes what the person puts into it.
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let listed = spaces(&dsh).await;
    assert!(listed.contains(now), "{listed:?}");
    let skill = json!({ "title": "Sundays", "description": "When it is open", "instructions": "Closed on Sundays" });
    let request = json!({ "spaceId": made.id, "skill": skill });
    let contents: SpaceContents = read(&dsh, "SaveSkill", request).await;
    assert_eq!(contents.skills.len(), 1);
    speak(&dsh, &made.id, "And Sunday?").await;
    heard(&mut frames, says("Closed then")).await;
    dsh.stop().await;
}

#[tokio::test]
async fn members_and_folders_are_there_from_the_start() {
    let (_main, main) = folder("hours.txt", "Open from ten");
    let (_extra, extra) = folder("prices.txt", "Bread: 3");
    let (_other, other) = folder("diary.txt", "Nobody's business");
    let looks = |path: PathBuf| call("read", json!({ "file_path": path }));
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the Writer", "steps": [
            {
                "after": "Members who are in this Space already, by `name`: researcher, general.",
                "answer": call("send_message", json!({ "agent": "researcher", "message": "Look up the hours" })),
            },
            { "after": "The file says ten", "answer": call("glob", json!({ "pattern": "*.txt", "path": extra })) },
            { "after": "prices.txt", "answer": looks(other.join("diary.txt")) },
            { "answer": say("All set for ten") },
            { "after": "Once more", "answer": call(
                "send_message", json!({ "agent": "general", "message": "Anything else?" }),
            ) },
            { "after": "Nothing else", "answer": say("That is all") },
        ] },
        { "who": "You are the Researcher", "steps": [
            { "after": "Look up the hours", "answer": looks(other.join("diary.txt")) },
            { "after": "outside the folders of this Space", "answer": looks(main.join("hours.txt")) },
            { "after": "Open from ten", "answer": say("The file says ten") },
        ] },
        { "who": "You are the General Bot", "steps": [{ "after": "Anything else?", "answer": say("Nothing else") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let request = json!({
        "title": "The shop", "purpose": PURPOSE, "leadBotId": "writer",
        // Once is enough, and who leads is no member.
        "memberBotIds": ["researcher", "general", "researcher", "writer"],
        "folders": [{ "path": main }, { "path": extra }, { "path": extra.join("..").join(title(&extra)) }],
    });
    let made: Space = read(&dsh, "CreateSpace", request).await;
    assert_eq!(made.lead_bot_id, "writer");
    assert_eq!(made.member_bot_ids, ["researcher", "general"]);
    let titles: Vec<_> = made
        .folders
        .iter()
        .map(|folder| folder.title.as_str())
        .collect();
    assert_eq!(titles, [title(&main), title(&extra)]);
    let told = serde_json::to_string(&spaces(&dsh).await).unwrap();
    assert!(
        !told.contains(main.parent().unwrap().to_str().unwrap()),
        "where a folder is, nobody is told: {told}"
    );

    // The lead has the person's leave for what is in the folders, and asks for all else.
    let (_, task) = until(&mut frames, PURPOSE, TaskState::InputRequired).await;
    let [(decision, _)] = &decisions(&task)[..] else {
        panic!("one thing is asked")
    };
    assert_eq!(decision.tool, "read");
    assert!(decision.tool_input.contains("diary.txt"));
    let refusal = json!({ "decisionId": decision.id, "verdict": "VERDICT_REFUSED" });
    service::call(&dsh, "SendMessage", reply(&task, &[(refusal, "")]))
        .await
        .unwrap();
    heard(&mut frames, says("All set for ten")).await;
    until(&mut frames, PURPOSE, TaskState::Completed).await;
    dsh.stop().await;

    // A member that was put there and has never worked is there after the next start too.
    let (dsh, _events) = lab.hold().await;
    let mut space = Session::follow(&dsh, &made.id).await;
    let history = Value::from(space.history.clone()).to_string();
    assert!(!history.contains("Nobody's business"));
    space.say(&dsh, "Once more").await;
    while !texts(&space.turn().await, "assistant/message").contains(&"That is all".into()) {}
    dsh.stop().await;
}

#[tokio::test]
async fn what_cannot_be_a_space_is_refused() {
    let lab = Lab::new(&["--sequence", "success", "--repeat-last"]).await;
    let (dsh, _events) = lab.hold().await;
    let file = lab.work().join("file");
    fs::write(&file, "").unwrap();
    let hidden = lab.outside(".keys");
    fs::create_dir(&hidden).unwrap();
    let here = |path: PathBuf| json!([{ "path": path }]);

    for (field, value, name) in [
        ("title", json!(" "), "InvalidParamsError"),
        ("title", json!("a".repeat(81)), "InvalidParamsError"),
        ("purpose", json!(""), "InvalidParamsError"),
        ("leadBotId", json!("nobody"), "InvalidParamsError"),
        ("memberBotIds", json!(["nobody"]), "InvalidParamsError"),
        ("folders", json!([{ "id": "none" }]), "InvalidParamsError"),
        ("folders", json!([{}]), "InvalidParamsError"),
        ("folders", here("work".into()), "dshNoFolderError"),
        ("folders", here(lab.outside("none")), "dshNoFolderError"),
        ("folders", here(file), "dshNoFolderError"),
        ("folders", here("/".into()), "dshFolderNotAllowedError"),
        (
            "folders",
            here(lab.dsh_folder()),
            "dshFolderNotAllowedError",
        ),
        (
            "folders",
            here(lab.dsh_folder().join("dsh-shell")),
            "dshFolderNotAllowedError",
        ),
        // The person's own, and what programs keep there.
        ("folders", here(lab.outside("")), "dshFolderNotAllowedError"),
        ("folders", here(hidden), "dshFolderNotAllowedError"),
    ] {
        let mut request = json!({ "title": "The shop", "purpose": PURPOSE });
        request[field] = value;
        let (refusal, words) = refused(&dsh, "CreateSpace", request.clone()).await;
        assert_eq!(refusal, name, "{request}: {words}");
    }
    assert_eq!(spaces(&dsh).await.len(), 1, "nothing was made");
    dsh.stop().await;
}
