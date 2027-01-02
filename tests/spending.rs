//! What the models cost: counted for each task and each day, and still there after dsh has started again. In a real dsh with
//! our plugin. What the scripted model says it used, DeepSeek would charge for.

use crate::{
    lab::{Lab, stands},
    link::paired,
    protocol::{details, hand, read, say, tasks, until},
};
use dsh_host::service::{self, Status};
use dsh_protocol::{
    a2a::TaskState,
    dsh::{ListSpendingResponse, Spending},
};
use serde_json::json;

fn is_something(spent: &Spending) -> bool {
    spent.tokens > 0 && spent.cny > spent.usd && spent.usd > 0.0 && !spent.incomplete
}

#[tokio::test]
async fn what_a_task_and_a_day_cost_is_counted_and_kept() {
    let lab = Lab::with_scripts(&json!([
        { "who": "You are the SuperAgent", "steps": [
            { "answer": hand("writer-1", "Packing list", "Write it") },
            { "after": "Socks", "answer": say("It is ready") },
        ] },
        { "who": "You are the Writer", "steps": [{ "answer": say("Socks") }] },
    ]))
    .await;
    let (dsh, _events) = lab.hold().await;
    let mut frames = service::sync(&dsh).await.unwrap();
    let mut space = lab.default_space(&dsh).await;
    space.say(&dsh, "A packing list, please").await;
    until(&mut frames, "Packing list", TaskState::Completed).await;
    // The SuperAgent's own words are after the Bot's.
    let mut said = String::new();
    while !said.contains("It is ready") {
        said = serde_json::Value::from(space.turn().await).to_string();
    }

    let [task] = &tasks(&dsh).await[..] else {
        panic!("one task was handed out");
    };
    let on_task = details(task).spent.expect("the Bot used a model");
    assert!(is_something(&on_task), "{on_task:?}");

    let listed: ListSpendingResponse = read(&dsh, "ListSpending", json!({})).await;
    let [day] = &listed.days[..] else {
        panic!("it was all on one day, unless it was midnight: {listed:?}");
    };
    let in_all = day.spent.unwrap();
    assert!(is_something(&in_all));
    assert!(
        in_all.tokens > on_task.tokens && in_all.cny > on_task.cny,
        "what the SuperAgent used counts for the day alone"
    );
    dsh.stop().await;

    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    let phone = paired(&host).await;
    let there = phone.get("/spending").await;
    let there: ListSpendingResponse = serde_json::from_value(there).unwrap();
    assert_eq!(there, listed);
    assert!(!there.prices_of.is_empty());
    host.stop().await;
}
