//! What goes over the wire, against the fixtures the TypeScript package's tests also read.

use dsh_protocol::{A2A_VERSION, DSH_VERSION, a2a, dsh};
use serde_json::{Value, json};

#[test]
fn a_task_reads_from_proto_json_and_writes_back_unchanged() {
    let wire: Value = serde_json::from_str(include_str!("../fixtures/task.json")).unwrap();
    let task: a2a::Task = serde_json::from_value(wire.clone()).unwrap();
    assert_eq!(
        task.status.as_ref().unwrap().state(),
        a2a::TaskState::InputRequired
    );

    let mut written = serde_json::to_value(&task).unwrap();
    // Rust writes UTC as an offset. Proto JSON has every reader take both forms; the TypeScript tests read this one.
    assert_eq!(written["status"]["timestamp"], "2026-12-23T02:28:21+00:00");
    written["status"]["timestamp"] = wire["status"]["timestamp"].clone();
    // And every number in metadata as a floating one, which JSON doesn't tell apart.
    let version = &mut written["artifacts"][0]["metadata"]["dsh.deliverable"]["version"];
    assert_eq!(*version, 2.0);
    *version = json!(2);
    assert_eq!(written, wire);
}

#[test]
fn what_dsh_adds_to_a_task_is_in_metadata() {
    let task: Value = serde_json::from_str(include_str!("../fixtures/task.json")).unwrap();
    let details: dsh::TaskDetails =
        serde_json::from_value(task["metadata"]["dsh.task"].clone()).unwrap();
    assert_eq!(
        (details.title.as_str(), details.bot_id.as_str()),
        ("Trip to Kyoto", "researcher")
    );
    let part = &task["status"]["message"]["parts"][0];
    let decision: dsh::Decision =
        serde_json::from_value(part["metadata"]["dsh.decision"].clone()).unwrap();
    assert_eq!(decision.kind(), dsh::decision::Kind::Question);
    assert_eq!(decision.options.len(), 2);
    let artifact = &task["artifacts"][0];
    let deliverable: dsh::Deliverable =
        serde_json::from_value(artifact["metadata"]["dsh.deliverable"].clone()).unwrap();
    assert_eq!(deliverable.version, 2);
}

#[test]
fn every_kind_of_frame_reads_and_writes_back_unchanged() {
    let wire: Value = serde_json::from_str(include_str!("../fixtures/frames.json")).unwrap();
    let frames: Vec<dsh::SyncFrame> = serde_json::from_value(wire.clone()).unwrap();
    assert!(frames.iter().all(|frame| frame.payload.is_some()));
    assert_eq!(serde_json::to_value(&frames).unwrap(), wire);
}

#[test]
fn the_version_constants_are_the_ones_both_sides_exchange() {
    let versions: dsh::Versions =
        serde_json::from_str(include_str!("../fixtures/versions.json")).unwrap();
    assert_eq!(
        serde_json::to_value(&versions).unwrap(),
        json!({ "dsh": DSH_VERSION, "a2a": A2A_VERSION })
    );
}
