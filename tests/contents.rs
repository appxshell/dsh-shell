//! What the person puts into a Space: an MCP server and a skill reach its lead and its members, and nobody else, until they
//! are removed, and what a server signs in with stays in dsh's store of credentials. In a real dsh with our plugin.

use std::{fs, path::Path, process::Stdio};

use crate::{
    decisions::{decisions, reply},
    lab::{Lab, PATIENCE, Session, texts},
    protocol::{call, hand, heard, read, say, text, until},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service::{self, CallError},
};
use dsh_protocol::{
    a2a::{TaskState, part::Content},
    dsh::{SpaceContents, SyncFrame, mcp_server::At, sync_frame::Payload},
};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::{Child, Command},
    time::timeout,
};

/// Who leads which Space, by the first words of its instructions.
const SHOP: &str = "You are the General Bot";
const PARTY: &str = "You are the Writer";
const MEMBER: &str = "You are the Researcher";

/// What `mcp-server.ts` opens to.
const KEY: &str = "sesame-1234";

fn server_program() -> String {
    format!("bun \"{}/mcp-server.ts\"", env!("CARGO_MANIFEST_DIR"))
}

fn door(space: &str) -> Value {
    json!({
        "spaceId": space, "title": "The door", "commandLine": server_program(), "secrets": { "DOOR_KEY": KEY },
        "onlyReads": true,
    })
}

fn knock() -> Value {
    call("mcp__the-door__knock", json!({}))
}

fn take_up(skill: &str) -> Value {
    call("skill", json!({ "name": skill }))
}

async fn contents(dsh: &Dsh, space: &str) -> SpaceContents {
    read(dsh, "GetSpaceContents", json!({ "spaceId": space })).await
}

/// The name that apps know the refusal of a request by.
pub async fn refused(dsh: &Dsh, method: &str, request: Value) -> (&'static str, String) {
    let error: CallError = service::call(dsh, method, request).await.unwrap_err();
    (error.name(), error.to_string())
}

/// What the tools said to a lead until the end of its turn.
async fn results(space: &mut Session) -> Vec<String> {
    texts(&space.turn().await, "tool/result")
}

/// The files below a folder that have these words in them.
fn having(folder: &Path, words: &str) -> Vec<String> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            found.extend(having(&path, words));
        } else if String::from_utf8_lossy(&fs::read(&path).unwrap_or_default()).contains(words) {
            found.push(path.file_name().unwrap().to_string_lossy().into_owned());
        }
    }
    found
}

async fn changed(frames: &mut Subscription) -> SpaceContents {
    let found = async {
        loop {
            let frame = frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            if let Some(Payload::Contents(contents)) = frame.payload {
                return contents;
            }
        }
    };
    timeout(PATIENCE, found).await.expect("nothing has changed")
}

#[tokio::test]
async fn a_server_and_a_skill_reach_the_lead_and_its_members_alone() {
    let lab = Lab::with_scripts(&json!([
        { "who": PARTY, "steps": [
            { "answer": say("Good") },
            { "answer": knock() },
            { "answer": take_up("greeting") },
            { "answer": say("I have none of that") },
        ] },
        { "who": MEMBER, "steps": [
            { "answer": knock() },
            { "after": "The door opens", "answer": take_up("greeting") },
            { "after": "Say good morning", "answer": say("The member did both") },
        ] },
        { "who": SHOP, "steps": [
            { "answer": say("Good") },
            { "answer": knock() },
            { "answer": take_up("greeting") },
            { "answer": hand("researcher-1", "Knock", "Knock, and greet them") },
            { "after": "The member did both", "answer": say("All done") },
            { "after": "Once more", "answer": knock() },
            { "answer": take_up("greeting") },
            { "answer": say("It is gone") },
        ] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    // Both have begun before anything is in them.
    let mut shop = lab.space_of(&dsh, "general").await;
    shop.say(&dsh, "The shop").await;
    shop.turn().await;
    let mut party = lab.space_of(&dsh, "writer").await;
    party.say(&dsh, "The party").await;
    party.turn().await;
    let nothing = SpaceContents {
        space_id: shop.id.clone(),
        ..SpaceContents::default()
    };
    assert_eq!(contents(&dsh, &shop.id).await, nothing);

    let answer = service::call(&dsh, "AddMcpServer", door(&shop.id))
        .await
        .unwrap();
    assert!(!answer.to_string().contains(KEY), "{answer}");
    let added: SpaceContents = serde_json::from_value(answer).unwrap();
    assert_eq!(changed(&mut frames).await, added);
    let [server] = &added.mcp_servers[..] else {
        panic!("one server: {added:?}");
    };
    assert_eq!((&*server.id, &*server.title), ("the-door", "The door"));
    assert_eq!(server.secret_names, ["DOOR_KEY"]);
    assert_eq!(server.tools, ["knock"]);
    assert!(matches!(&server.at, Some(At::CommandLine(line)) if line.starts_with("bun ")));

    let skill = json!({ "title": "Greeting", "description": "How to greet", "instructions": "Say good morning" });
    let request = json!({ "spaceId": shop.id, "skill": skill });
    let added: SpaceContents = read(&dsh, "SaveSkill", request).await;
    assert_eq!(changed(&mut frames).await, added);
    assert_eq!(contents(&dsh, &shop.id).await, added);
    assert_eq!(added.skills[0].id, "greeting");

    shop.say(&dsh, "Knock and greet").await;
    let results_in_shop = results(&mut shop).await;
    assert_eq!(results_in_shop[0], "The door opens");
    assert!(
        results_in_shop[1].contains("Say good morning"),
        "{results_in_shop:?}"
    );
    heard(&mut frames, |message| text(&message.parts[0]) == "All done").await;

    party.say(&dsh, "Knock and greet").await;
    let results_in_party = results(&mut party).await;
    for result in &results_in_party {
        assert!(!result.contains("The door opens"), "{result}");
        assert!(!result.contains("good morning"), "{result}");
    }
    assert_eq!(results_in_party.len(), 2);

    // dsh has written down everything that was said, done and kept by now.
    assert_eq!(having(&lab.dsh_folder(), KEY), [".credentials.yaml"]);

    let request = json!({ "spaceId": shop.id, "serverId": "the-door" });
    let left: SpaceContents = read(&dsh, "RemoveMcpServer", request).await;
    assert_eq!(left.mcp_servers, []);
    let request = json!({ "spaceId": shop.id, "skillId": "greeting" });
    let left: SpaceContents = read(&dsh, "RemoveSkill", request).await;
    assert_eq!(left, nothing);
    assert_eq!(having(&lab.dsh_folder(), KEY), Vec::<String>::new());

    let mut shop = Session::follow(&dsh, &shop.id).await;
    shop.say(&dsh, "Once more").await;
    let results = results(&mut shop).await;
    assert_eq!(results.len(), 2, "{results:?}");
    for result in &results {
        assert!(!result.contains("The door"), "{result}");
        assert!(!result.contains("good morning"), "{result}");
    }
    dsh.stop().await;
}

/// `mcp-server.ts` over HTTP, and its address.
async fn over_http() -> (Child, String) {
    let mut server = Command::new("bun")
        .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/mcp-server.ts"))
        .arg("--http")
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(server.stdout.take().unwrap()).lines();
    let address = timeout(PATIENCE, lines.next_line()).await.unwrap().unwrap();
    (server, address.expect("the server didn't start"))
}

#[tokio::test]
async fn a_closed_space_still_has_a_server_and_asks_before_it_uses_it() {
    let lab = Lab::with_scripts(&json!([
        { "who": MEMBER, "steps": [
            { "answer": knock() },
            { "after": "only the Bot that leads this Space can ask", "answer": say("The member may not") },
        ] },
        { "who": SHOP, "steps": [
            { "answer": say("Good") },
            { "answer": hand("researcher-1", "Knock", "Knock") },
            { "after": "The member may not", "answer": knock() },
            { "after": "The door opens", "answer": say("It is open") },
        ] },
    ]))
    .await;
    let (_server, address) = over_http().await;
    let (dsh, _events) = lab.hold().await;
    let mut shop = lab.space_of(&dsh, "general").await;
    shop.say(&dsh, "The shop").await;
    shop.turn().await;
    let request = json!({
        "spaceId": shop.id, "title": "The door", "url": format!("{address}?token=hush-5678"),
        "secrets": { "X-Door-Key": KEY },
    });
    let added: SpaceContents = read(&dsh, "AddMcpServer", request).await;
    assert_eq!(added.mcp_servers[0].at, Some(At::Url(address)));
    assert_eq!(
        having(&lab.dsh_folder(), "hush-5678"),
        [".credentials.yaml"]
    );
    dsh.stop().await;

    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    assert_eq!(contents(&dsh, &shop.id).await, added);
    let message = json!({
        "messageId": "ask", "contextId": shop.id, "role": "ROLE_USER", "parts": [{ "text": "Knock" }],
    });
    let request = json!({ "message": message });
    service::call(&dsh, "SendMessage", request).await.unwrap();
    let (_, task) = until(&mut frames, "Knock", TaskState::InputRequired).await;
    let asked = decisions(&task);
    let [(decision, server)] = &asked[..] else {
        panic!("one decision: {asked:?}");
    };
    assert_eq!(
        (&*decision.tool, &**server),
        ("mcp__the-door__knock", "The door")
    );
    let answer = json!({ "decisionId": decision.id, "verdict": "VERDICT_ALLOWED" });
    let request = reply(&task, &[(answer, "")]);
    service::call(&dsh, "SendMessage", request).await.unwrap();
    heard(&mut frames, |message| {
        matches!(&message.parts[0].content, Some(Content::Text(said)) if said == "It is open")
    })
    .await;

    // With the Space goes all that was in it.
    let request = json!({ "request": { "sessionId": shop.id } });
    dsh.call("workspace/deleteSession", request).await.unwrap();
    let gone = async {
        while !having(&lab.dsh_folder(), KEY).is_empty() {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    };
    timeout(PATIENCE, gone).await.expect("the secret is kept");
    dsh.stop().await;
}

#[tokio::test]
async fn what_cannot_be_added_leaves_nothing() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (dsh, _events) = lab.hold().await;
    let shop = lab.space_of(&dsh, "general").await;
    shop.say(&dsh, "The shop").await;

    let mut broken = door(&shop.id);
    broken["commandLine"] = json!(format!("{} --broken", server_program()));
    let (name, why) = refused(&dsh, "AddMcpServer", broken).await;
    assert_eq!(name, "dshServerFailedError");
    assert!(!why.contains(KEY), "{why}");
    let nowhere =
        json!({ "spaceId": shop.id, "title": "Nowhere", "commandLine": "no-such-program" });
    let (name, _) = refused(&dsh, "AddMcpServer", nowhere).await;
    assert_eq!(name, "dshServerFailedError");

    let mut reaching = door(&shop.id);
    reaching["commandLine"] = json!("bun ${credential:DEEPSEEK_API_KEY}");
    let in_the_open =
        json!({ "spaceId": shop.id, "title": "Far", "url": "http://example.com/mcp" });
    let nameless = json!({ "spaceId": shop.id, "title": " ", "commandLine": "bun" });
    for request in [reaching, in_the_open, nameless] {
        let (name, _) = refused(&dsh, "AddMcpServer", request).await;
        assert_eq!(name, "InvalidParamsError");
    }
    let unknown = json!({ "id": "none", "title": "T", "description": "D", "instructions": "I" });
    let request = json!({ "spaceId": shop.id, "skill": unknown });
    let (name, _) = refused(&dsh, "SaveSkill", request).await;
    assert_eq!(name, "InvalidParamsError");

    lab.default_space(&dsh).await;
    for (method, request) in [
        ("GetSpaceContents", json!({ "spaceId": "default" })),
        ("AddMcpServer", door("default")),
    ] {
        let (name, _) = refused(&dsh, method, request).await;
        assert_eq!(name, "UnsupportedOperationError");
    }
    let left = contents(&dsh, &shop.id).await;
    assert!(left.mcp_servers.is_empty() && left.skills.is_empty());
    assert_eq!(having(&lab.dsh_folder(), KEY), Vec::<String>::new());
    dsh.stop().await;
}
