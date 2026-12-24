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
    assert_eq!(written, wire);
}

#[test]
fn a_task_says_what_it_is_and_who_does_it() {
    let task: Value = serde_json::from_str(include_str!("../fixtures/task.json")).unwrap();
    let details: dsh::TaskDetails =
        serde_json::from_value(task["metadata"]["dsh.task"].clone()).unwrap();
    assert_eq!(
        (details.title.as_str(), details.bot_id.as_str()),
        ("Trip to Kyoto", "researcher")
    );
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
