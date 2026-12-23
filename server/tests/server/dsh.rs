//! The connection to dsh, against the real dsh this repository pins and upstream's scripted model.

use std::fs;

use crate::lab::{self, Events, Lab, PATIENCE, Session, open, texts};
use dsh_shell_server::dsh::{DshError, DshEvent, DshSource};
use serde_json::json;
use tokio::{
    io::{AsyncBufReadExt, BufReader, copy_bidirectional},
    net::{TcpListener, TcpStream},
    process::Child,
    sync::watch,
    time::timeout,
};

/// The model runs one command that needs leave to write outside the session's folder, then says it is done.
fn asks_for_approval() -> [&'static str; 8] {
    [
        "--sequence",
        "tool_call_success,success",
        "--tool-name",
        "bash",
        "--tool-arguments",
        r#"{"command":"echo written > ../note.txt","description":"Write a note","sandbox_permissions":"danger-full-access","justification":"The note goes outside"}"#,
        "--success-text",
        "All done",
    ]
}

#[tokio::test]
async fn a_conversation_with_an_approved_tool_call() {
    let lab = Lab::new(&asks_for_approval()).await;
    let (dsh, mut events) = lab.hold().await;
    let mut session = lab.session(&dsh).await;

    session.say(&dsh, "Write a note").await;
    let request = events.asked().await;
    assert_eq!(request.name, "approval/request");
    assert_eq!(request.session, session.id);
    assert_eq!(request.body["toolName"], "bash");
    assert!(
        !lab.outside("note.txt").exists(),
        "nothing runs before the answer"
    );

    dsh.answer(&request.id, json!("allowed-once"))
        .await
        .unwrap();
    let turn = session.turn().await;
    assert_eq!(
        fs::read_to_string(lab.outside("note.txt")).unwrap(),
        "written\n"
    );
    assert_eq!(texts(&turn, "assistant/message"), ["All done"]);
    assert_eq!(turn.last().unwrap()["data"]["reason"]["kind"], "completed");

    // Without a gap: the session's own numbering goes on from what the snapshot held.
    let numbers: Vec<_> = turn
        .iter()
        .map(|event| event["seq"].as_u64().unwrap())
        .collect();
    let first = session.history.last().unwrap()["seq"].as_u64().unwrap() + 1;
    assert!(
        numbers
            .iter()
            .copied()
            .eq(first..first + numbers.len() as u64),
        "{numbers:?}"
    );
    dsh.stop().await;
}

#[tokio::test]
async fn a_rejected_tool_call_never_runs() {
    let lab = Lab::new(&asks_for_approval()).await;
    let (dsh, mut events) = lab.hold().await;
    let mut session = lab.session(&dsh).await;

    session.say(&dsh, "Write a note").await;
    let request = events.asked().await;
    dsh.answer(&request.id, json!("rejected")).await.unwrap();
    session.turn().await;
    assert!(!lab.outside("note.txt").exists());
    dsh.stop().await;
}

#[tokio::test]
async fn a_question_gets_its_answer() {
    let question = r#"{"questions":[{"id":"day","question":"Which day?","options":[{"label":"Monday"},{"label":"Friday"}]}]}"#;
    let script = [
        "--sequence",
        "tool_call_success,success",
        "--tool-name",
        "ask_user_question",
    ];
    let lab = Lab::new(&[&script[..], &["--tool-arguments", question]].concat()).await;
    let (dsh, mut events) = lab.hold().await;
    let mut session = lab.session(&dsh).await;

    session.say(&dsh, "Plan the review").await;
    let request = events.asked().await;
    assert_eq!(request.name, "user-questions/request");
    assert_eq!(request.body["questions"][0]["question"], "Which day?");

    let answer = json!({ "answers": [{ "id": "day", "selected": ["Friday"] }] });
    dsh.answer(&request.id, answer.clone()).await.unwrap();
    let turn = session.turn().await;
    let told: Vec<serde_json::Value> = texts(&turn, "tool/result")
        .iter()
        .map(|text| serde_json::from_str(text).unwrap())
        .collect();
    assert_eq!(told, [answer]);
    dsh.stop().await;
}

/// A dsh that was started by someone else, and the address it printed.
async fn started_elsewhere(lab: &Lab) -> (Child, String) {
    let mut command: tokio::process::Command = lab.dsh().into();
    let mut dsh = command
        .args(["--profile", "web", "--no-open", "--port", "0"])
        .stdout(std::process::Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(dsh.stdout.take().unwrap()).lines();
    let line = timeout(PATIENCE, lines.next_line())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    let address = line.strip_prefix("dsh web: ").unwrap().into();
    tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
    (dsh, address)
}

fn connect(address: &str) -> DshSource {
    DshSource::Connect(address.parse().unwrap())
}

#[tokio::test]
async fn a_running_dsh_is_shared_and_left_running() {
    let lab = Lab::new(&["--sequence", "success", "--success-text", "Hello"]).await;
    let (mut running, address) = started_elsewhere(&lab).await;

    let (first, _events) = open(connect(&address)).await.unwrap();
    let mut session = lab.session(&first).await;
    session.say(&first, "Hi").await;
    session.turn().await;
    first.stop().await;
    assert!(
        running.try_wait().unwrap().is_none(),
        "it isn't ours to stop"
    );

    // A later connection finds the session and goes on with it.
    let (second, _events) = open(connect(&address)).await.unwrap();
    let sessions = second
        .call("session/list", json!({ "_request": {} }))
        .await
        .unwrap();
    assert_eq!(sessions["items"][0]["sessionId"], session.id);
    let mut session = Session::follow(&second, &session.id).await;
    assert_eq!(texts(&session.history, "assistant/message"), ["Hello"]);
    session.say(&second, "And again").await;
    assert_eq!(texts(&session.turn().await, "assistant/message"), ["Hello"]);

    // Signed in to dsh isn't signed in to a DeepSeek account; dsh tells that apart, and no one has signed in here.
    let account = second.call("account/getState", json!({})).await.unwrap();
    assert_eq!(account["status"], "signed-out", "{account}");
}

/// Puts a cable between the server and a dsh: returns the address at its near end, and what cuts it. Whoever connects
/// after the cut gets through again.
async fn cable(address: &str) -> (String, watch::Sender<()>) {
    let (dsh, rest) = address
        .strip_prefix("http://")
        .unwrap()
        .split_once('/')
        .unwrap();
    let dsh = dsh.to_owned();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let near = format!("http://{}/{rest}", listener.local_addr().unwrap());
    let (cut, watched) = watch::channel(());
    tokio::spawn(async move {
        while let Ok((mut near, _)) = listener.accept().await {
            let (dsh, mut watched) = (dsh.clone(), watched.clone());
            watched.mark_unchanged();
            tokio::spawn(async move {
                let Ok(mut far) = TcpStream::connect(dsh).await else {
                    return;
                };
                tokio::select! {
                    _ = copy_bidirectional(&mut near, &mut far) => {}
                    _ = watched.changed() => {}
                }
            });
        }
    });
    (near, cut)
}

async fn back_online(events: &mut Events) -> DshError {
    let reason = events
        .until(|event| match event {
            DshEvent::Offline(reason) => Some(reason),
            _ => None,
        })
        .await;
    events
        .until(|event| matches!(event, DshEvent::Online).then_some(()))
        .await;
    reason
}

#[tokio::test]
async fn a_lost_connection_comes_back_with_what_still_waits() {
    let lab = Lab::new(&asks_for_approval()).await;
    let (_running, address) = started_elsewhere(&lab).await;
    let (address, cut) = cable(&address).await;
    let (dsh, mut events) = open(connect(&address)).await.unwrap();
    let mut session = lab.session(&dsh).await;
    session.say(&dsh, "Write a note").await;
    let request = events.asked().await;

    cut.send_replace(());
    let reason = back_online(&mut events).await;
    assert!(matches!(reason, DshError::Disconnected), "{reason}");
    assert_eq!(events.asked().await, request);
    dsh.answer(&request.id, json!("allowed-once"))
        .await
        .unwrap();

    // The subscription went with the old connection; following again starts with everything so far.
    let stream =
        async { while !matches!(session.next().await, Some(Err(DshError::Disconnected))) {} };
    timeout(PATIENCE, stream).await.unwrap();
    lab::exists(&lab.outside("note.txt")).await;
    let mut session = Session::follow(&dsh, &session.id).await;
    if !session
        .history
        .iter()
        .any(|event| event["type"] == "turn/end")
    {
        let rest = session.turn().await;
        session.history.extend(rest);
    }
    assert_eq!(texts(&session.history, "assistant/message"), ["All done"]);
}

#[tokio::test]
async fn a_dsh_restarted_elsewhere_ends_the_connection() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (mut running, address) = started_elsewhere(&lab).await;
    let (dsh, mut events) = open(connect(&address)).await.unwrap();

    running.kill().await.unwrap();
    let port = address
        .rsplit(':')
        .next()
        .unwrap()
        .split('/')
        .next()
        .unwrap();
    let mut command: tokio::process::Command = lab.dsh().into();
    let _restarted = command
        .args(["--profile", "web", "--no-open", "--port", port])
        .stdout(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .unwrap();

    events
        .until(|event| matches!(event, DshEvent::Offline(DshError::SignInRefused)).then_some(()))
        .await;
    assert!(events.0.recv().await.is_none(), "it stops trying");
    let refused = dsh.call("session/list", json!({ "_request": {} })).await;
    assert!(
        matches!(refused, Err(DshError::Disconnected)),
        "{refused:?}"
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_dsh_that_dies_is_started_again() {
    let lab = Lab::new(&["--sequence", "success", "--success-text", "Hello"]).await;
    let held = || DshSource::Hold(tokio::process::Command::new(lab.dsh_program()));
    let (dsh, mut events) = open(held()).await.unwrap();

    let first = lab.pid();
    lab::kill(&first, "KILL");
    back_online(&mut events).await;
    let second = lab.pid();
    assert_ne!(second, first);
    let mut session = lab.session(&dsh).await;
    session.say(&dsh, "Hi").await;
    session.turn().await;

    dsh.stop().await;
    assert!(!lab::runs(&second));
    let (dsh, _events) = open(held()).await.unwrap();
    let session = Session::follow(&dsh, &session.id).await;
    assert_eq!(texts(&session.history, "assistant/message"), ["Hello"]);
    dsh.stop().await;
}

/// A long answer in one-letter pieces: thousands of items in a burst.
#[tokio::test]
async fn a_slow_reader_loses_only_its_own_subscription() {
    const LETTERS: usize = 10_000;
    let answer = "x".repeat(LETTERS);
    let lab = Lab::new(&[
        "--sequence",
        "success",
        "--chunk-size",
        "1",
        "--success-text",
        &answer,
    ])
    .await;
    let (dsh, mut events) = lab.hold().await;
    let mut session = lab.session(&dsh).await;
    let request = json!({ "request": {
        "address": { "kind": "session", "sessionId": session.id }, "assistantStream": true,
    } });
    let mut slow = dsh.subscribe("session/follow", request.clone()).unwrap();
    let mut quick = dsh.subscribe("session/follow", request).unwrap();

    session.say(&dsh, "Go on").await;
    let read = async {
        let mut pieces = Vec::new();
        loop {
            let item = quick.next().await.unwrap().unwrap();
            let frame = &item["frame"];
            if frame["type"] == "chunk" {
                pieces.push(frame["index"].as_u64().unwrap());
            } else if frame["type"] == "end" {
                return pieces;
            }
        }
    };
    let pieces = timeout(PATIENCE, read).await.unwrap();
    assert!(pieces.len() > LETTERS, "{}", pieces.len());
    assert!(
        pieces.iter().copied().eq(0..pieces.len() as u64),
        "in order, none missing"
    );
    session.turn().await;

    let drain = async {
        loop {
            match slow.next().await {
                Some(Ok(_)) => {}
                ended => return ended,
            }
        }
    };
    let ended = timeout(PATIENCE, drain).await.unwrap();
    assert!(matches!(ended, Some(Err(DshError::Lagged))), "{ended:?}");
    assert!(
        events
            .0
            .try_recv()
            .is_ok_and(|event| !matches!(event, DshEvent::Offline(_)))
    );
    dsh.stop().await;
}

#[tokio::test]
async fn what_dsh_refuses_says_why() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let (running, address) = started_elsewhere(&lab).await;
    let (dsh, _events) = open(connect(&address)).await.unwrap();

    let missing = json!({ "request": { "sessionId": "session-none", "title": "New" } });
    let refused = dsh.call("session/rename", missing).await.unwrap_err();
    assert!(
        matches!(&refused, DshError::Refused { code, .. } if code == "session/not-found"),
        "{refused}"
    );
    let missing =
        json!({ "request": { "address": { "kind": "session", "sessionId": "session-none" } } });
    let mut stream = dsh.subscribe("session/follow", missing).unwrap();
    let refused = timeout(PATIENCE, stream.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap_err();
    assert!(
        matches!(&refused, DshError::Refused { code, .. } if code == "session/not-found"),
        "{refused}"
    );
    assert!(stream.next().await.is_none());

    let (origin, _) = address.split_once("token=").unwrap();
    let refused = open(connect(&format!("{origin}token=wrong")))
        .await
        .err()
        .unwrap();
    assert!(matches!(refused, DshError::SignInRefused), "{refused}");

    drop(running);
    let (_, token) = address.split_once("token=").unwrap();
    let unreachable = async {
        loop {
            match open(connect(&address)).await {
                Err(error @ DshError::Unreachable(_)) => return error,
                _ => tokio::time::sleep(std::time::Duration::from_millis(50)).await,
            }
        }
    };
    let unreachable = timeout(PATIENCE, unreachable).await.unwrap();
    assert!(!format!("{unreachable} {unreachable:?}").contains(token));
}

#[tokio::test]
async fn a_dsh_that_cannot_start_is_reported() {
    let missing = DshSource::Hold(tokio::process::Command::new("no-such-dsh"));
    let error = open(missing).await.err().unwrap();
    assert!(matches!(error, DshError::NotStarted(_)), "{error}");

    // Any program that ends without printing an address.
    let ends = DshSource::Hold(tokio::process::Command::new("cargo"));
    let error = open(ends).await.err().unwrap();
    assert!(matches!(error, DshError::Exited(_)), "{error}");
}
