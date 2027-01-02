//! `dsh-shell` as a program: how it runs, stops, and controls the one that runs.

use std::{
    env, fs, iter,
    os::unix::fs::PermissionsExt,
    path::PathBuf,
    process::{Command, Output, Stdio},
    sync::LazyLock,
    time::Duration,
};

use crate::{
    lab::{self, Lab, PATIENCE},
    link::Phone,
};
use dsh_host::service::Status;
use serde_json::Value;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    process::{Child, ChildStdout},
    time::timeout,
};

const READY: &str = "Ready";

/// The program, built from what is in `cli/` now.
static PROGRAM: LazyLock<PathBuf> = LazyLock::new(|| {
    let build = Command::new(env!("CARGO"))
        .args(["build", "--locked", "--package", "dsh-shell"])
        .args(["--message-format", "json"])
        .current_dir(env!("CARGO_MANIFEST_DIR"))
        .output()
        .unwrap();
    assert!(build.status.success(), "the program doesn't build");
    String::from_utf8(build.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .find_map(|message| Some(message["executable"].as_str()?.into()))
        .expect("the program was built")
});

/// The program for the dsh of a lab, never for the one of whoever runs the tests. The `node` that it finds first is one
/// that dsh runs on, whatever this computer or Bun has put in PATH.
fn program(lab: &Lab, arguments: &[&str]) -> Command {
    lab.install_node();
    let ours = env::var_os("PATH").unwrap();
    let path = iter::once(lab.programs()).chain(env::split_paths(&ours));
    let mut program = Command::new(&*PROGRAM);
    program
        .env("PATH", env::join_paths(path).unwrap())
        .env("DSH_HOME", lab.dsh_folder())
        .args(arguments)
        .arg("--state-folder")
        .arg(lab.outside("state"));
    program
}

/// What a command of it printed, and whether it succeeded.
fn says(lab: &Lab, arguments: &[&str]) -> (bool, String) {
    let Output {
        status,
        stdout,
        stderr,
    } = program(lab, arguments).output().unwrap();
    let said = String::from_utf8([stdout, stderr].concat()).unwrap();
    (status.success(), said)
}

struct Running {
    process: Child,
    output: BufReader<ChildStdout>,
}

impl Running {
    fn start(mut command: Command) -> Self {
        command.stdout(Stdio::piped());
        let mut process = tokio::process::Command::from(command)
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let output = BufReader::new(process.stdout.take().unwrap());
        Self { process, output }
    }

    /// The program on this dsh, or the one that runs, with no relay.
    fn host(lab: &Lab, dsh: &str) -> Self {
        let arguments = ["run", "--no-relay", "--name", "Home computer", "--dsh", dsh];
        Self::start(program(lab, &arguments))
    }

    /// Reads on until a line that starts with this.
    async fn until(&mut self, start: &str) -> String {
        loop {
            let mut line = String::new();
            let read = timeout(PATIENCE, self.output.read_line(&mut line)).await;
            let read = read.unwrap_or_else(|_| panic!("it never said {start:?}"));
            assert!(read.unwrap() > 0, "it ended without saying {start:?}");
            if line.starts_with(start) {
                return line.trim().into();
            }
        }
    }

    /// Ends it as systemd ends a service.
    async fn stop(mut self) {
        lab::ask_to_end(&self.process.id().unwrap().to_string());
        let mut rest = String::new();
        let read = timeout(PATIENCE, self.output.read_to_string(&mut rest)).await;
        read.unwrap().unwrap();
        assert_eq!(rest, "Stopped\n");
        assert!(self.process.wait().await.unwrap().success());
    }
}

async fn lab() -> Lab {
    Lab::new(&["--sequence", "success"]).await
}

fn own_dsh(lab: &Lab) -> String {
    lab.dsh_program().to_str().unwrap().into()
}

#[tokio::test]
async fn it_runs_until_it_is_asked_to_stop_and_stops_its_dsh() {
    let lab = lab().await;
    let mut host = Running::host(&lab, &own_dsh(&lab));
    host.until("No device has paired").await;
    host.until(READY).await;
    let (ready, said) = says(&lab, &["status"]);
    assert!(ready && said.starts_with(READY), "{said}");

    let (second, said) = says(&lab, &["run", "--no-relay"]);
    assert!(!second && said.contains("already running"), "{said}");

    let dsh = lab.pid().await;
    host.stop().await;
    assert!(!lab::runs(&dsh));
    for command in ["status", "pair", "devices"] {
        let (done, said) = says(&lab, &[command]);
        assert!(!done && said.contains("isn't running"), "{command}: {said}");
    }
}

#[tokio::test]
async fn it_says_what_is_missing_and_goes_on() {
    let lab = lab().await;
    let mut host = Running::host(&lab, "no-such-dsh");
    host.until("dsh can't be found").await;
    let (ready, said) = says(&lab, &["status"]);
    assert!(!ready && said.contains("can't be found"), "{said}");

    let _dsh = lab.start().await;
    host.until(READY).await;
    host.stop().await;
}

#[tokio::test]
async fn it_leaves_a_dsh_alone_that_it_did_not_start() {
    let lab = lab().await;
    let mut dsh = lab.start().await;
    lab.connect().await.0.stop().await;
    // What a host that was killed wrote down about a dsh that has ended since.
    fs::create_dir(lab.outside("state")).unwrap();
    fs::set_permissions(lab.outside("state"), fs::Permissions::from_mode(0o700)).unwrap();
    fs::write(
        lab.outside("state/dsh.json"),
        r#"{"origin":"http://127.0.0.1:9/"}"#,
    )
    .unwrap();

    let mut host = Running::host(&lab, "no-such-dsh");
    host.until(READY).await;
    host.stop().await;
    assert!(dsh.try_wait().unwrap().is_none());
}

/// One that is killed can't stop the dsh it started. The next one takes it over, with what was said in it, instead of adding
/// a second, and stops it in the end.
#[tokio::test]
async fn it_takes_over_the_dsh_of_one_that_was_killed() {
    let lab = lab().await;
    let mut first = Running::host(&lab, &own_dsh(&lab));
    first.until(READY).await;
    first.process.kill().await.unwrap();
    let left = lab.outside("state/control.sock");
    assert!(fs::exists(left).unwrap());
    let (_, said) = says(&lab, &["status"]);
    assert!(said.contains("isn't running"), "{said}");

    let mut second = Running::host(&lab, "no-such-dsh");
    second.until(READY).await;
    assert!(says(&lab, &["status"]).0);
    let dsh = lab.pid().await;
    second.stop().await;
    assert!(!lab::runs(&dsh));
    assert!(!fs::exists(lab.outside("state/dsh.json")).unwrap());
}

/// The one taken over is the host's own from then on.
#[tokio::test]
async fn a_dsh_taken_over_is_started_again_when_it_dies() {
    let lab = lab().await;
    let mut first = Running::host(&lab, &own_dsh(&lab));
    first.until(READY).await;
    first.process.kill().await.unwrap();
    let left = lab.pid().await;

    // The app, in the place of the program.
    let host = lab.host().await;
    lab::stands(&host, |status| *status == Status::Ready).await;
    assert_eq!(lab.pid().await, left);
    lab::kill(&left);
    lab::stands(&host, |status| matches!(status, Status::Offline { .. })).await;
    lab::stands(&host, |status| *status == Status::Ready).await;
    let again = lab.pid().await;
    assert_ne!(again, left);
    host.stop().await;
    assert!(!lab::runs(&again));
}

/// The whole way: a device pastes the code that the terminal shows, the next start still knows it, and the person
/// renames and removes it.
#[tokio::test]
async fn a_device_pairs_with_the_code_it_shows_and_stays_paired() {
    let lab = lab().await;
    let mut first = Running::host(&lab, &own_dsh(&lab));
    first.until(READY).await;
    let mut pairing = Running::start(program(&lab, &["pair"]));
    let code = pairing.until("link1").await;
    pairing.until("No relay").await;
    let phone = Phone::pair(&code).await;
    pairing.until("Aning's phone has paired").await;
    assert!(pairing.process.wait().await.unwrap().success());
    let listed = phone.get("/spaces").await;
    assert_eq!(listed["spaces"][0]["id"], "default", "{listed}");
    first.stop().await;

    let mut second = Running::host(&lab, &own_dsh(&lab));
    second.until(READY).await;
    let listed = phone.get("/spaces").await;
    assert_eq!(listed["spaces"][0]["id"], "default", "{listed}");

    // It comes back to the host by itself, a moment later.
    let online = async {
        loop {
            let (_, said) = says(&lab, &["devices"]);
            if said.contains("Aning's phone  online") {
                return said;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    };
    let said = timeout(PATIENCE, online).await.unwrap();
    let id = said.split_whitespace().next().unwrap();
    assert!(says(&lab, &["devices", "rename", "Aning's phone", "Old phone"]).0);
    let (_, said) = says(&lab, &["devices"]);
    assert!(said.contains("Old phone"), "{said}");
    let (found, said) = says(&lab, &["devices", "revoke", "Aning's phone"]);
    assert!(!found && said.contains("No paired device"), "{said}");
    let (revoked, said) = says(&lab, &["devices", "revoke", id]);
    assert!(
        revoked && said.contains("Old phone is no longer paired"),
        "{said}"
    );
    second.stop().await;
}
