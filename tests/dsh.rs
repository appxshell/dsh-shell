//! The connection to dsh, against the real dsh this repository pins and upstream's scripted model.

use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::lab::{self, Events, Lab, PATIENCE, Session, open, texts};
use dsh_host::dsh::{DshError, DshEvent, DshSource, Held};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt, copy_bidirectional},
    net::{TcpListener, TcpStream},
    sync::{mpsc, watch},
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
    let told: Vec<Value> = texts(&turn, "tool/result")
        .iter()
        .map(|text| serde_json::from_str(text).unwrap())
        .collect();
    assert_eq!(told, [answer]);
    dsh.stop().await;
}

#[tokio::test]
async fn a_running_dsh_is_found_shared_and_left_running() {
    let lab = Lab::new(&["--sequence", "success", "--success-text", "Hello"]).await;
    let mut running = lab.start().await;

    let (first, _events) = lab.connect().await;
    let mut session = lab.session(&first).await;
    session.say(&first, "Hi").await;
    session.turn().await;
    first.stop().await;
    assert!(
        running.try_wait().unwrap().is_none(),
        "it isn't ours to stop"
    );

    // A later connection finds the session and goes on with it.
    let (second, _events) = lab.connect().await;
    let sessions = second
        .call("session/list", json!({ "_request": {} }))
        .await
        .unwrap();
    // The plugin makes the default Space's session meanwhile, so ours isn't always the latest.
    let mut listed = sessions["items"].as_array().unwrap().iter();
    assert!(
        listed.any(|listed| listed["sessionId"] == session.id),
        "{sessions}"
    );
    let mut session = Session::follow(&second, &session.id).await;
    assert_eq!(texts(&session.history, "assistant/message"), ["Hello"]);
    session.say(&second, "And again").await;
    assert_eq!(texts(&session.turn().await, "assistant/message"), ["Hello"]);

    // Signed in to dsh isn't signed in to a DeepSeek account; dsh tells that apart, and no one has signed in here.
    let account = second.call("account/getState", json!({})).await.unwrap();
    assert_eq!(account["status"], "signed-out", "{account}");
}

/// Puts a cable between the host and the dsh that runs: returns a folder that leads to the near end, and what cuts
/// the cable. Whoever connects after the cut gets through again.
async fn cable(lab: &Lab) -> (PathBuf, watch::Sender<()>) {
    let mut told: Value =
        serde_json::from_slice(&fs::read(&lab::told(&lab.dsh_folder())[0]).unwrap()).unwrap();
    let dsh = told["origin"].as_str().unwrap().replace("http://", "");
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    told["origin"] = format!("http://{}", listener.local_addr().unwrap()).into();
    let near = lab.outside("cabled");
    fs::create_dir_all(near.join("state/dsh-shell/running")).unwrap();
    fs::write(
        near.join("state/dsh-shell/running/1.json"),
        told.to_string(),
    )
    .unwrap();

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
    let _running = lab.start().await;
    lab.connect().await.0.stop().await;
    let (cabled, cut) = cable(&lab).await;
    let (dsh, mut events) = open(DshSource::Connect(cabled)).await.unwrap();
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
async fn a_dsh_restarted_elsewhere_is_found_again() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut running = lab.start().await;
    let (dsh, mut events) = lab.connect().await;

    // Killed, it leaves its file behind; the new one answers elsewhere and has another secret.
    running.kill().await.unwrap();
    let _restarted = lab.start().await;
    back_online(&mut events).await;
    lab.session(&dsh).await;
    assert_eq!(
        lab::told(&lab.dsh_folder()).len(),
        1,
        "the old file is gone"
    );
}

#[tokio::test]
async fn only_the_dsh_that_knows_the_secret_is_trusted() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut running = lab.start().await;
    lab.connect().await.0.stop().await;

    // Another program at the address of a dsh that was killed, and the latest to have started. It takes everything it
    // is asked for a yes.
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let stale = json!({
        "origin": format!("http://{}", listener.local_addr().unwrap()), "secret": "s3cret", "startedAt": u64::MAX,
    });
    let real = lab::told(&lab.dsh_folder()).remove(0);
    fs::write(real.with_file_name("1.json"), stale.to_string()).unwrap();
    let (heard, mut requests) = mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut request = vec![0; 4096];
            let length = stream.read(&mut request).await.unwrap();
            heard
                .send(String::from_utf8_lossy(&request[..length]).into_owned())
                .unwrap();
            let answer = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: 64\r\n\r\n{}",
                "0".repeat(64)
            );
            stream.write_all(answer.as_bytes()).await.unwrap();
        }
    });

    let (dsh, _events) = lab.connect().await;
    lab.session(&dsh).await;
    dsh.stop().await;
    let request = requests.recv().await.unwrap();
    assert!(request.starts_with("GET /dsh-shell/proof"), "{request}");
    assert!(!request.contains("s3cret"), "{request}");

    running.kill().await.unwrap();
    let refused = open(DshSource::Connect(lab.dsh_folder())).await;
    assert!(matches!(refused, Err(DshError::NotRunning)));
}

/// dsh removes its file when it stops, and nobody else on the computer can read it before.
#[cfg(unix)]
#[tokio::test]
async fn what_opens_dsh_stays_private_and_goes_with_it() {
    use std::os::unix::fs::PermissionsExt;

    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut running = lab.start().await;
    lab.connect().await.0.stop().await;
    let told = lab::told(&lab.dsh_folder());
    let [file] = told.as_slice() else {
        panic!("{told:?}");
    };
    let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(file), 0o600);
    assert_eq!(mode(file.parent().unwrap()), 0o700);

    lab::kill(&running.id().unwrap().to_string(), "TERM");
    timeout(PATIENCE, running.wait()).await.unwrap().unwrap();
    assert!(lab::told(&lab.dsh_folder()).is_empty());
}

#[cfg(unix)]
#[tokio::test]
async fn a_dsh_that_dies_is_started_again() {
    let lab = Lab::new(&["--sequence", "success", "--success-text", "Hello"]).await;
    let held = || Held::new(tokio::process::Command::new(lab.dsh_program()));
    let (dsh, mut events) = open(held().into()).await.unwrap();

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
    let (dsh, _events) = open(held().into()).await.unwrap();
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
    let (dsh, _events) = lab.hold().await;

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

    dsh.stop().await;
}

#[tokio::test]
async fn a_dsh_that_cannot_start_is_reported() {
    let missing = Held::new(tokio::process::Command::new("no-such-dsh")).into();
    let error = open(missing).await.err().unwrap();
    assert!(matches!(error, DshError::NotStarted(_)), "{error}");

    // Any program that ends without printing an address.
    let ends = Held::new(tokio::process::Command::new("cargo")).into();
    let error = open(ends).await.err().unwrap();
    assert!(matches!(error, DshError::Exited(_)), "{error}");
}
