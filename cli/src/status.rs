use std::error::Error;

use dsh_host::{control::Control, service::Status};

pub async fn status(control: &Control) -> Result<(), Box<dyn Error>> {
    let status = control.status().await?;
    let words = in_words(&status);
    if status != Status::Ready {
        return Err(words.into());
    }
    println!("{words}");
    Ok(())
}

/// How things stand, and what the person can do about it.
pub fn in_words(status: &Status) -> String {
    match status {
        Status::Starting => "Looking for dsh".into(),
        Status::Ready => "Ready: paired devices can use the dsh on this computer".into(),
        Status::NotInstalled => {
            "dsh can't be found. Install DeepSeek Harness, or give its path with --dsh".into()
        }
        Status::NoPlugin => "dsh runs without the DSH Shell plugin. Add it to dsh's web profile, \
             and start dsh again"
            .into(),
        Status::OtherPlugin { dsh, a2a } => format!(
            "The DSH Shell plugin in dsh is of another version: it speaks the DSH protocol {dsh} \
             with A2A {a2a}. Update the plugin and dsh-shell, and start dsh again"
        ),
        Status::NoModelKey => "dsh has no model to ask. Give it a model key".into(),
        Status::Offline { reason } => format!("dsh is offline: {reason}"),
    }
}
