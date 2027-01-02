//! The host as the desktop app holds it: how it gets to dsh, what it says of it, and what another program can do with it
//! through the socket.

use std::fs;

use crate::lab::{self, Lab, stands};
use dsh_host::{
    Host, StartError,
    service::{CallError, Status},
};
use serde_json::json;

async fn lab() -> Lab {
    Lab::new(&["--sequence", "success"]).await
}

#[tokio::test]
async fn it_starts_at_once_and_stops_the_dsh_it_started() {
    let lab = lab().await;
    let host = lab.host().await;
    assert_eq!(host.status(), Status::Starting);
    let refused = host.call("ListSpaces", json!({})).await;
    assert!(matches!(refused, Err(CallError::Dsh(_))), "{refused:?}");

    stands(&host, |status| *status == Status::Ready).await;
    let listed = host.call("ListSpaces", json!({})).await.unwrap();
    assert_eq!(listed["spaces"][0]["id"], "default");
    host.sync().await.unwrap();

    let dsh = lab.pid().await;
    host.stop().await;
    assert!(!lab::runs(&dsh));
}

#[tokio::test]
async fn it_waits_for_a_dsh_that_is_not_installed_yet() {
    let lab = lab().await;
    let mut config = lab.host_config();
    config.dsh = lab::named("installed-later").into();
    let host = Host::start(config).await.unwrap();
    stands(&host, |status| {
        matches!(status, Status::NotInstalled { .. })
    })
    .await;

    let program = lab.programs().join(lab::named("installed-later"));
    fs::rename(lab.dsh_program(), program).unwrap();
    stands(&host, |status| *status == Status::Ready).await;
    host.stop().await;
}

/// Nobody sees what an app prints.
#[tokio::test]
async fn what_dsh_reports_is_in_its_log() {
    let lab = lab().await;
    let mut config = lab.host_config();
    config.dsh = lab::named("broken").into();
    lab.install_script("broken", "console.error('no such module'); process.exit(1)");
    let log = config.dsh_log.clone().unwrap();
    let host = Host::start(config).await.unwrap();

    stands(&host, |status| matches!(status, Status::Offline { .. })).await;
    let said = fs::read_to_string(&log).unwrap();
    assert!(said.starts_with("no such module\n"), "{said}");
    #[cfg(unix)]
    assert_eq!(lab::mode(&log), 0o600);
    host.stop().await;
}

#[tokio::test]
async fn it_says_that_dsh_has_no_model_key_until_it_has() {
    let lab = lab().await.without_key();
    let host = lab.host().await;
    stands(&host, |status| *status == Status::NoModelKey).await;

    let (dsh, _events) = lab.connect().await;
    let key = json!({ "ref": "DEEPSEEK_API_KEY", "value": "a-key" });
    dsh.call("credentials/set", key).await.unwrap();
    stands(&host, |status| *status == Status::Ready).await;
    dsh.stop().await;
    host.stop().await;
}

#[tokio::test]
async fn it_says_that_dsh_went_and_came_back() {
    let lab = lab().await;
    let host = lab.host().await;
    stands(&host, |status| *status == Status::Ready).await;
    lab::kill(&lab.pid().await);
    stands(&host, |status| matches!(status, Status::Offline { .. })).await;
    stands(&host, |status| *status == Status::Ready).await;
    host.stop().await;
}

#[tokio::test]
async fn only_one_has_a_state_folder() {
    let lab = lab().await;
    let host = lab.host().await;
    let second = Host::start(lab.host_config()).await;
    assert!(matches!(second, Err(StartError::AlreadyRunning)));
    host.stop().await;
    drop(host);
    lab.host().await.stop().await;
}

/// On Windows nothing but the app is a host, and it has no socket.
#[cfg(unix)]
mod socket {
    use std::{os::unix::fs::PermissionsExt, time::Duration};

    use dsh_host::control::{Control, ControlError};
    use tokio::time::timeout;

    use super::*;
    use crate::{
        lab::{PATIENCE, exists, mode},
        link::Phone,
    };

    #[tokio::test]
    async fn no_other_user_gets_in() {
        let lab = lab().await;
        let host = lab.host().await;
        let second = Host::start(lab.host_config()).await;
        assert!(matches!(second, Err(StartError::AlreadyRunning)));
        // The one that failed has left the socket of the first alone.
        let state = lab.outside("state");
        let control = Control::new(&state);
        control.status().await.unwrap();

        assert_eq!(mode(&state), 0o700);
        assert_eq!(mode(&state.join("control.sock")), 0o600);
        host.stop().await;
        let gone = control.status().await;
        assert!(matches!(gone, Err(ControlError::NotRunning)), "{gone:?}");

        let mut config = lab.host_config();
        config.state_folder = lab.outside("open-state");
        fs::create_dir(&config.state_folder).unwrap();
        fs::set_permissions(&config.state_folder, fs::Permissions::from_mode(0o755)).unwrap();
        let open = Host::start(config).await;
        assert!(matches!(open, Err(StartError::FolderShared(_))));
    }

    #[tokio::test]
    async fn another_program_pairs_renames_and_revokes_through_the_socket() {
        let lab = lab().await;
        let host = lab.host().await;
        exists(&lab.outside("state/control.sock")).await;
        let control = Control::new(&lab.host_config().state_folder);
        assert!(control.devices().await.unwrap().is_empty());

        let code = control.create_code().await.unwrap();
        assert!(code.local_only);
        let _phone = Phone::pair(&code.text).await;
        let paired = code.paired().await.unwrap().unwrap();
        assert_eq!(paired.name, "Aning's phone");

        let online = async {
            while !control.devices().await.unwrap()[0].online {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        timeout(PATIENCE, online).await.expect("it never came");

        control.rename(paired.id, "Old phone").await.unwrap();
        assert_eq!(host.devices()[0].name, "Old phone");
        let refused = control.rename(paired.id, "").await;
        assert!(matches!(refused, Err(ControlError::Refused(_))));

        control.revoke(paired.id).await.unwrap();
        assert!(host.devices().is_empty());
        let refused = control.revoke(paired.id).await;
        assert!(matches!(refused, Err(ControlError::Refused(_))));
        host.stop().await;
    }

    /// Nobody can see it any more, so nobody should get in with it.
    #[tokio::test]
    async fn a_code_ends_with_the_program_that_showed_it() {
        let lab = lab().await;
        let host = lab.host().await;
        let control = Control::new(&lab.host_config().state_folder);
        let code = control.create_code().await.unwrap();
        let text = code.text.clone();
        drop(code);
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(Phone::try_pair(&text).await.is_none());

        let code = control.create_code().await.unwrap();
        let waiting = tokio::spawn(code.paired());
        host.stop().await;
        let ended = timeout(PATIENCE, waiting).await.unwrap().unwrap();
        assert!(!matches!(ended, Ok(Some(_))));
    }
}
