//! What Spaces do at set times: the person sets it up, or asks a lead to, and the lead gets to it when it is due. In a real
//! dsh with our plugin, each agent on a script of its own.

use std::time::{Duration, SystemTime};

use crate::{
    contents::refused,
    lab::{Lab, PATIENCE, texts},
    protocol::{added, call, details, hand, heard, read, say, text, until},
};
use dsh_host::{
    dsh::{Dsh, Subscription},
    service,
};
use dsh_protocol::{
    a2a::{Role, TaskState},
    dsh::{
        ListSpaceTimelineResponse, Schedule, Scheduled, Schedules, SyncFrame, schedule::State,
        sync_frame::Payload, timing::Repeat,
    },
};
use pbjson_types::Timestamp;
use serde_json::{Value, json};
use tokio::time::{sleep, timeout};

const SUPERAGENT: &str = "You are the SuperAgent";
const SHOP: &str = "You are the General Bot";

/// Once, this many seconds from now, as an agent writes it.
fn in_seconds(seconds: u64) -> String {
    let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    let at = Timestamp {
        seconds: (now.unwrap().as_secs() + seconds).try_into().unwrap(),
        nanos: 0,
    };
    let written = serde_json::to_value(at).unwrap();
    let digits = written.as_str().unwrap()[..19].replace(['-', ':'], "");
    format!("DTSTART:{digits}Z\nRRULE:FREQ=DAILY;COUNT=1")
}

fn set_up(target: &str, rrule: &str) -> Value {
    let arguments = json!({
        "title": "Morning post", "prompt": "Sort my post", "rrule": rrule, "target": target,
    });
    call("schedule_create", arguments)
}

async fn all(dsh: &Dsh) -> Vec<Schedule> {
    let listed: Schedules = read(dsh, "ListSchedules", json!({})).await;
    listed.schedules
}

/// Waits for the schedules to be like that, as `Sync` tells of them.
async fn told(frames: &mut Subscription, wanted: impl Fn(&[Schedule]) -> bool) {
    let found = async {
        loop {
            let frame = frames.next().await.expect("Sync ended").unwrap();
            let frame: SyncFrame = serde_json::from_value(frame).unwrap();
            if let Some(Payload::Schedules(Schedules { schedules })) = frame.payload
                && wanted(&schedules)
            {
                return;
            }
        }
    };
    timeout(PATIENCE, found).await.expect("nobody told of it");
}

#[tokio::test]
async fn a_lead_sets_it_up_when_asked_and_gets_to_it_on_time() {
    let lab = Lab::with_scripts(&json!([
        { "who": SUPERAGENT,
          "tools": [
            "ask_user_question", "draft_bot", "forget", "interrupt_agent", "list_agents", "present", "remember",
            "schedule_create", "schedule_edit", "send_message", "send_to_space", "subagent", "wait_agent",
          ],
          "steps": [
            { "answer": set_up("new", &in_seconds(600)) },
            { "after": "Only \\\"this_session\\\"", "answer": set_up("this_session", &in_seconds(15)) },
            { "answer": say("I will") },
            { "after": "[SCHEDULE REMINDER", "answer": hand("writer-1", "Post", "Sort it") },
            { "answer": say("The Writer is on it") },
            { "after": "All sorted", "answer": say("Your post is sorted") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": say("All sorted") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut space = lab.default_space(&dsh).await;
    space.say(&dsh, "Sort my post in the morning").await;
    let events = space.turn().await;
    assert_eq!(texts(&events, "assistant/message"), ["I will"]);

    let schedules = all(&dsh).await;
    let [schedule] = &schedules[..] else {
        panic!("{schedules:?}")
    };
    assert_eq!(schedule.space_id, "default");
    assert_eq!(schedule.title, "Morning post");
    assert_eq!(schedule.instruction, "Sort my post");
    assert_eq!(schedule.state(), State::Active);
    assert!(schedule.next_at.is_some() && schedule.last_at.is_none());
    let timing = schedule.timing.as_ref().unwrap();
    assert_eq!(timing.repeat(), Repeat::Once);

    // The person reads what they have asked for, and not what dsh makes of it for the lead.
    let due = heard(&mut frames, |message| {
        text(&message.parts[0]) == "Sort my post"
    })
    .await;
    assert_eq!(due.role(), Role::User);
    let scheduled: Scheduled = added(due.metadata.as_ref(), "dsh.scheduled");
    assert_eq!(scheduled.schedule_ids, [&*schedule.id]);
    heard(&mut frames, |message| {
        text(&message.parts[0]) == "Your post is sorted"
    })
    .await;
    let request = json!({ "spaceId": "default" });
    let said: ListSpaceTimelineResponse = read(&dsh, "ListSpaceTimeline", request).await;
    let found = said
        .messages
        .iter()
        .find(|message| message.message_id == due.message_id);
    assert_eq!(found, Some(&due));
    let [ended] = &all(&dsh).await[..] else {
        panic!("it is gone")
    };
    assert_eq!(ended.state(), State::Ended);
    assert!(ended.next_at.is_none() && ended.last_at.is_some());
    dsh.stop().await;
}

#[tokio::test]
async fn the_person_sets_up_changes_pauses_runs_and_deletes_it() {
    let lab = Lab::with_scripts(&json!([{ "who": SHOP, "steps": [
        { "answer": say("Hello") },
        { "after": "every MO, FR at 09:30 (Asia/Shanghai)", "answer": say("I see it") },
        { "after": "[SCHEDULE REMINDER", "answer": hand("writer-1", "Post", "Sort it") },
        { "answer": say("The Writer is on it") },
        { "after": "It is open", "answer": say("The shop is open") },
        { "answer": call("schedule_edit", json!({ "id": "schedule-other", "action": "delete" })) },
        { "after": "has no schedule with that", "answer": say("There is none") },
    ] }, { "who": "You are the Writer", "steps": [{ "answer": say("It is open") }] }]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut shop = lab.space_of(&dsh, "general").await;
    shop.say(&dsh, "Hello").await;
    shop.turn().await;

    let daily = json!({ "repeat": "REPEAT_DAILY", "time": "08:00", "timeZone": "Asia/Shanghai" });
    let once = |date: &str| json!({ "repeat": "REPEAT_ONCE", "date": date, "time": "08:00" });
    let asked = |timing: &Value| json!({ "spaceId": shop.id, "title": "Open", "instruction": "Is the shop open?", "timing": timing });
    let mut elsewhere = asked(&daily);
    elsewhere["spaceId"] = "nowhere".into();
    let mut untitled = asked(&daily);
    untitled["title"] = " ".into();
    let monthly = json!({ "repeat": "REPEAT_MONTHLY", "time": "08:00", "dayOfMonth": 32 });
    for request in [
        elsewhere,
        untitled,
        asked(&json!({})),
        asked(&monthly),
        asked(&once("2020-01-01")),
        asked(&once("soon")),
    ] {
        let (name, _) = refused(&dsh, "CreateSchedule", request).await;
        assert_eq!(name, "InvalidParamsError");
    }

    let made: Schedule = read(&dsh, "CreateSchedule", asked(&daily)).await;
    assert_eq!(made.space_id, shop.id);
    assert_eq!(all(&dsh).await, std::slice::from_ref(&made));
    told(&mut frames, |schedules| {
        schedules == std::slice::from_ref(&made)
    })
    .await;
    let weekly = json!({
        "scheduleId": made.id,
        "timing": { "repeat": "REPEAT_WEEKLY", "time": "09:30", "weekdays": [1, 5], "timeZone": "Asia/Shanghai" },
    });
    let changed: Schedule = read(&dsh, "UpdateSchedule", weekly).await;
    assert_eq!(changed.title, "Open");
    assert_eq!(changed.timing.as_ref().unwrap().weekdays, [1, 5]);
    // Its lead knows of it from then on.
    shop.say(&dsh, "What do you do by yourself?").await;
    assert_eq!(texts(&shop.turn().await, "assistant/message"), ["I see it"]);

    let pause = json!({ "scheduleId": made.id, "paused": true });
    let paused: Schedule = read(&dsh, "UpdateSchedule", pause).await;
    assert_eq!(paused.state(), State::Paused);
    assert!(paused.next_at.is_none());

    // Now too, whatever its times are.
    let request = json!({ "scheduleId": made.id });
    let run: Schedule = read(&dsh, "RunSchedule", request.clone()).await;
    assert_eq!(run.state(), State::Paused);
    assert!(run.last_at.is_some());
    let (_, task) = until(&mut frames, "Open", TaskState::Completed).await;
    assert_eq!(details(&task).title, "Open");

    shop.say(&dsh, "Stop the other one").await;
    heard(&mut frames, |message| {
        text(&message.parts[0]) == "There is none"
    })
    .await;
    dsh.stop().await;

    // dsh has started before its schedules are read.
    let (dsh, _events) = lab.hold().await;
    let there = async {
        while all(&dsh).await.is_empty() {
            sleep(Duration::from_millis(20)).await;
        }
    };
    timeout(PATIENCE, there).await.expect("it is gone");
    assert_eq!(all(&dsh).await[0].id, made.id);
    service::call(&dsh, "DeleteSchedule", request.clone())
        .await
        .unwrap();
    assert_eq!(all(&dsh).await, []);
    // Somebody else may have been faster.
    service::call(&dsh, "DeleteSchedule", request.clone())
        .await
        .unwrap();
    let (name, _) = refused(&dsh, "RunSchedule", request).await;
    assert_eq!(name, "InvalidParamsError");
    dsh.stop().await;
}
