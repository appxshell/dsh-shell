//! From a computer without anything to a first answer, one thing at a time, as the app leads through it. The programs are
//! in a folder that stands for PATH: upstream's dsh as npm installs it, and little ones in the place of npm and pnpm. The
//! keys are made up, and DeepSeek is `model.ts`, which takes one of them.

use std::{fs, path::Path, time::Duration};

use dsh_host::{
    Host, HostConfig, SetupError,
    service::{CallError, Status},
};
use serde_json::{Value, json};
use tokio::time::{sleep, timeout};

use crate::{
    lab::{self, GOOD_KEY, Lab, PATIENCE, default_sessions, stands},
    protocol::say,
};

const PLUGIN: &str = "@appxshell/dsh-plugin";

async fn lab() -> Lab {
    Lab::with_scripts(&json!([{ "who": "You are the SuperAgent", "steps": [
        { "answer": say("It works") },
    ] }]))
    .await
}

/// A computer that has nothing yet.
fn bare(lab: &Lab) -> HostConfig {
    HostConfig {
        dsh: lab::named("dsh").into(),
        path: Some(lab.path()),
        ..lab.host_config()
    }
}

/// One with all that the person installs themselves.
fn equipped(lab: &Lab) -> HostConfig {
    let config = bare(lab);
    lab.install_dsh();
    lab.install_pnpm();
    config
}

/// What dsh's web profile has of plugins: the line of ours, if it is there.
fn in_profile(lab: &Lab) -> Value {
    let manifest = lab.dsh_folder().join("profiles/web/package.json");
    let manifest: Value = serde_json::from_slice(&fs::read(manifest).unwrap()).unwrap();
    manifest["dependencies"][PLUGIN].clone()
}

/// Makes the plugin in a folder one that speaks a version of the protocol that is gone.
fn make_old(plugin: &Path) {
    let file = plugin.join("lib/index.js");
    let built = fs::read_to_string(&file).unwrap();
    let old = built.replace("DSH_VERSION = \"v1\"", "DSH_VERSION = \"v0\"");
    assert_ne!(old, built);
    fs::write(file, old).unwrap();
}

/// Every file below a folder that has this text in it.
fn holding(folder: &Path, text: &str) -> Vec<String> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder).unwrap().flatten() {
        let kind = entry.file_type().unwrap();
        if kind.is_dir() {
            found.extend(holding(&entry.path(), text));
        } else if kind.is_file()
            && String::from_utf8_lossy(&fs::read(entry.path()).unwrap()).contains(text)
        {
            found.push(entry.file_name().to_string_lossy().into());
        }
    }
    found
}

/// How every command begins that the person is given.
fn npm_install() -> String {
    format!("{} install --global", lab::named("npm"))
}

fn install_npm(lab: &Lab) {
    let folder = json!(lab.outside("npm"));
    lab.install_script("npm", &format!("console.log({folder})"));
}

#[tokio::test]
async fn from_nothing_to_a_first_answer() {
    let lab = lab().await;
    let config = bare(&lab);
    lab.remove_node();
    let host = Host::start(config).await.unwrap();
    stands(&host, |status| *status == Status::NoNode).await;

    install_npm(&lab);
    lab.install_node();
    stands(&host, |status| {
        matches!(status, Status::NotInstalled { command }
            if command.starts_with(&format!("{} @deepseek-ai/dsh@", npm_install())) && command.ends_with(" pnpm@10"))
    })
    .await;

    lab.install_dsh();
    stands(&host, |status| {
        *status
            == Status::NoPnpm {
                command: format!("{} pnpm@10", npm_install()),
            }
    })
    .await;
    lab.install_pnpm();
    stands(&host, |status| *status == Status::NoPlugin).await;
    // Nothing of ours is in dsh before the person has said yes.
    assert_eq!(in_profile(&lab), Value::Null);
    assert!(!lab.dsh_folder().join("dsh-shell").exists());

    host.add_plugin().await.unwrap();
    assert_eq!(host.status(), Status::NoModelKey);
    let ours = format!(
        "link:{}",
        lab.dsh_folder().join("dsh-shell/plugin").display()
    );
    assert_eq!(in_profile(&lab), ours);

    for wrong in ["sk-made-up-and-wrong", "", "sk with spaces"] {
        let refused = host.keep_key(wrong).await;
        assert!(
            matches!(refused, Err(SetupError::KeyRefused)),
            "{refused:?}"
        );
    }
    assert_eq!(host.status(), Status::NoModelKey);
    host.keep_key(&format!(" {GOOD_KEY}\n")).await.unwrap();
    assert_eq!(host.status(), Status::Ready);
    assert!(holding(&lab.outside(""), "sk-made-up-and-wrong").is_empty());
    assert_eq!(holding(&lab.outside(""), GOOD_KEY), [".credentials.yaml"]);

    let message = json!({
        "messageId": "first", "contextId": "default", "role": "ROLE_USER", "parts": [{ "text": "Hello" }],
    });
    host.call("SendMessage", json!({ "message": message }))
        .await
        .unwrap();
    let answered = async {
        loop {
            let request = json!({ "spaceId": "default" });
            let said = host.call("ListSpaceTimeline", request).await.unwrap();
            if said.to_string().contains("It works") {
                return;
            }
            sleep(Duration::from_millis(50)).await;
        }
    };
    timeout(PATIENCE, answered).await.expect("no answer came");
    host.stop().await;
}

#[tokio::test]
async fn a_key_that_cannot_be_tried_is_not_kept() {
    let lab = lab().await;
    let mut config = equipped(&lab);
    config.deepseek = "http://127.0.0.1:9".into();
    let host = Host::start(config).await.unwrap();
    stands(&host, |status| *status == Status::NoPlugin).await;
    host.add_plugin().await.unwrap();
    let untried = host.keep_key(GOOD_KEY).await;
    assert!(
        matches!(untried, Err(SetupError::KeyNotTried(_))),
        "{untried:?}"
    );
    assert_eq!(host.status(), Status::NoModelKey);
    assert!(holding(&lab.outside(""), GOOD_KEY).is_empty());
    host.stop().await;
}

/// It is there from a host before this one, which an update of the app has replaced.
#[tokio::test]
async fn the_plugin_follows_the_host_that_added_it() {
    let lab = lab().await;
    let host = Host::start(equipped(&lab)).await.unwrap();
    stands(&host, |status| *status == Status::NoPlugin).await;
    host.add_plugin().await.unwrap();
    host.stop().await;
    drop(host);

    make_old(&lab.dsh_folder().join("dsh-shell/plugin"));
    let host = Host::start(equipped(&lab)).await.unwrap();
    stands(&host, |status| *status != Status::Starting).await;
    assert_eq!(host.status(), Status::NoModelKey);
    host.stop().await;
}

#[tokio::test]
async fn another_copy_of_the_plugin_is_replaced_when_the_person_wants_it() {
    let lab = lab().await;
    let host = Host::start(equipped(&lab)).await.unwrap();
    stands(&host, |status| *status == Status::NoPlugin).await;
    host.add_plugin().await.unwrap();
    host.stop().await;
    drop(host);
    // As if they had added it from somewhere else.
    let elsewhere = lab.outside("elsewhere");
    fs::rename(lab.dsh_folder().join("dsh-shell/plugin"), &elsewhere).unwrap();
    make_old(&elsewhere);
    let profile = lab.dsh_folder().join("profiles/web");
    let link = profile.join("node_modules").join(PLUGIN);
    // A link to a folder is a folder on Windows.
    fs::remove_file(&link)
        .or_else(|_| fs::remove_dir(&link))
        .unwrap();
    lab::link(&elsewhere, &link).unwrap();
    let manifest = profile.join("package.json");
    let ours = lab.dsh_folder().join("dsh-shell/plugin");
    let in_json = |path: &Path| json!(path).to_string().replace('"', "");
    let changed = fs::read_to_string(&manifest)
        .unwrap()
        .replace(&in_json(&ours), &in_json(&elsewhere));
    fs::write(&manifest, &changed).unwrap();

    let host = Host::start(equipped(&lab)).await.unwrap();
    stands(&host, |status| matches!(status, Status::OtherPlugin { .. })).await;
    assert_eq!(fs::read_to_string(&manifest).unwrap(), changed);
    host.add_plugin().await.unwrap();
    assert_eq!(host.status(), Status::NoModelKey);
    assert_eq!(in_profile(&lab), format!("link:{}", ours.display()));
    host.stop().await;
}

/// The person started it in a terminal, and the host can't know of it before the plugin is in it.
#[tokio::test]
async fn a_dsh_that_runs_already_takes_the_plugin_up_and_is_used() {
    let lab = lab().await.without_plugin();
    let config = equipped(&lab);
    let mut theirs = lab.start().await;
    let host = Host::start(config).await.unwrap();
    stands(&host, |status| *status == Status::NoPlugin).await;
    host.add_plugin().await.unwrap();
    assert_eq!(host.status(), Status::Ready, "theirs has a key");

    let running = lab::told(&lab.dsh_folder());
    let name = format!("{}.json", theirs.id().unwrap());
    assert_eq!(running.len(), 1, "{running:?}");
    assert!(running[0].ends_with(name), "{running:?}");
    let (dsh, _events) = lab.connect().await;
    lab.default_space(&dsh).await;
    assert_eq!(default_sessions(&dsh).await.len(), 1);
    dsh.stop().await;

    host.stop().await;
    assert!(
        theirs.try_wait().unwrap().is_none(),
        "it isn't ours to stop"
    );
}

/// A new version of the plugin loads only when dsh starts, and that one isn't the host's to start.
#[tokio::test]
async fn a_dsh_of_theirs_keeps_the_old_plugin_until_they_start_it_again() {
    let lab = lab().await;
    let host = Host::start(equipped(&lab)).await.unwrap();
    stands(&host, |status| *status == Status::NoPlugin).await;
    host.add_plugin().await.unwrap();
    host.stop().await;
    drop(host);
    let plugin = lab.dsh_folder().join("dsh-shell/plugin");
    make_old(&plugin);

    let mut theirs = lab.start_installed().await;
    // It is up a moment before our plugin tells of it.
    lab.connect().await.0.stop().await;
    let host = Host::start(equipped(&lab)).await.unwrap();
    stands(&host, |status| matches!(status, Status::OtherPlugin { .. })).await;
    host.add_plugin().await.unwrap();
    assert!(matches!(host.status(), Status::OtherPlugin { .. }));
    assert!(holding(&plugin, "DSH_VERSION = \"v0\"").is_empty());

    lab::kill(&lab.pid().await);
    theirs.wait().await.unwrap();
    let _theirs = lab.start_installed().await;
    stands(&host, |status| *status == Status::NoModelKey).await;
    host.stop().await;
    lab::kill(&lab.pid().await);
}

#[tokio::test]
async fn a_dsh_of_another_version_is_told_from_a_missing_one() {
    let lab = lab().await;
    let config = bare(&lab);
    install_npm(&lab);
    lab.install_pnpm();
    let of = |version: &str| {
        format!("if (process.argv[2] !== '--version') process.exit(1); console.log('{version}')")
    };
    lab.install_script("dsh", &of("0.3.0"));
    let host = Host::start(config).await.unwrap();
    stands(&host, |status| {
        matches!(status, Status::OtherDsh { version, command: Some(command) }
            if version == "0.3.0" && command.starts_with(&format!("{} @deepseek-ai/dsh@", npm_install())))
    })
    .await;

    lab.install_script("dsh", &of("99.0.0"));
    stands(&host, |status| {
        matches!(status, Status::OtherDsh { version, command: None } if version == "99.0.0")
    })
    .await;
    // A device hears only that dsh isn't there.
    let refused = host.call("ListSpaces", json!({})).await;
    assert!(matches!(refused, Err(CallError::Dsh(_))), "{refused:?}");
    host.stop().await;
}
