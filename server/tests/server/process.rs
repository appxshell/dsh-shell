//! The server as a process: how it starts, holds dsh and stops.

use std::{
    path::Path,
    process::{Command, Stdio},
};

use crate::{
    lab::{self, Lab, PATIENCE},
    link::Phone,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    process::{Child, ChildStdout},
    time::timeout,
};

/// The server for the dsh of a folder, never for the one of whoever runs the tests. It keeps its key beside that folder.
fn server(dsh_folder: &Path) -> Command {
    let mut server = Command::new(env!("CARGO_BIN_EXE_dsh-shell-server"));
    server
        .env("DSH_HOME", dsh_folder)
        .args(["--name", "Home computer", "--no-relay", "--state-folder"])
        .arg(dsh_folder.with_extension("link"));
    server
}

#[test]
fn it_tells_its_version() {
    let output = server(Path::new("none")).arg("--version").output().unwrap();
    assert!(output.status.success());
    let expected = format!("dsh-shell-server {}\n", env!("CARGO_PKG_VERSION"));
    assert_eq!(String::from_utf8(output.stdout).unwrap(), expected);
}

#[test]
fn it_says_when_it_cannot_reach_dsh() {
    let empty = tempfile::tempdir().unwrap();
    let output = server(empty.path())
        .args(["--dsh", "no-such-dsh"])
        .output()
        .unwrap();
    assert!(!output.status.success());
    let said = String::from_utf8(output.stderr).unwrap();
    assert!(said.contains("dsh can't be started"), "{said}");
}

struct Running {
    process: Child,
    output: BufReader<ChildStdout>,
}

impl Running {
    fn start(command: Command) -> Self {
        let mut process = tokio::process::Command::from(command)
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let output = BufReader::new(process.stdout.take().unwrap());
        Self { process, output }
    }

    async fn says(&mut self, expected: &str) {
        let line = self.line().await;
        assert!(line.contains(expected), "{line:?} instead of {expected:?}");
    }

    /// The pairing code it shows as long as no device has paired, as text below the picture of it.
    async fn offers(&mut self) -> String {
        self.says("To pair a device").await;
        let code = loop {
            let line = self.line().await;
            if line.starts_with("link1") {
                break line;
            }
        };
        self.line().await;
        self.says("No relay").await;
        code.trim().into()
    }

    async fn line(&mut self) -> String {
        let mut line = String::new();
        timeout(PATIENCE, self.output.read_line(&mut line))
            .await
            .unwrap()
            .unwrap();
        line
    }

    #[cfg(unix)]
    async fn stop(mut self) {
        lab::kill(&self.process.id().unwrap().to_string(), "TERM");
        let mut rest = String::new();
        timeout(PATIENCE, self.output.read_to_string(&mut rest))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(rest, "DSH Shell server stopped\n");
        assert!(self.process.wait().await.unwrap().success());
    }
}

/// What systemd sends to stop a service, and what the desktop app will send when it quits.
#[cfg(unix)]
#[tokio::test]
async fn it_stops_with_the_dsh_it_started() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut command = server(&lab.dsh_folder());
    command.arg("--dsh").arg(lab.dsh_program());
    let mut server = Running::start(command);
    server.says("started").await;
    server.says("Starting dsh").await;
    server.says("Connected to dsh").await;
    server.offers().await;
    assert!(lab::runs(&lab.pid()));

    server.stop().await;
    assert!(!lab::runs(&lab.pid()));
}

#[cfg(unix)]
#[tokio::test]
async fn it_connects_to_the_dsh_that_runs_and_leaves_it_running() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut dsh = lab.start().await;
    lab.connect().await.0.stop().await;

    let mut command = server(&lab.dsh_folder());
    command.args(["--dsh", "no-such-dsh"]);
    let mut server = Running::start(command);
    server.says("started").await;
    server.says("Connected to dsh").await;
    server.offers().await;
    server.stop().await;
    assert!(dsh.try_wait().unwrap().is_none());
}

/// A server that is killed can't stop the dsh it started. The next one takes it over instead of adding a second.
#[cfg(unix)]
#[tokio::test]
async fn it_goes_on_with_the_dsh_of_a_server_that_was_killed() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut command = server(&lab.dsh_folder());
    command.arg("--dsh").arg(lab.dsh_program());
    let mut first = Running::start(command);
    first.says("started").await;
    first.says("Starting dsh").await;
    first.says("Connected to dsh").await;
    first.offers().await;
    lab.connect().await.0.stop().await;
    first.process.kill().await.unwrap();

    let mut command = server(&lab.dsh_folder());
    command.args(["--dsh", "no-such-dsh"]);
    let mut second = Running::start(command);
    second.says("started").await;
    second.says("Connected to dsh").await;
    second.offers().await;
    second.stop().await;
    lab::kill(&lab.pid(), "TERM");
}

/// The whole way: a device pastes the code that the terminal shows, and the next server on the same folder still knows it.
#[cfg(unix)]
#[tokio::test]
async fn a_device_pairs_with_the_code_it_shows_and_stays_paired() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let start = || {
        let mut command = server(&lab.dsh_folder());
        command.arg("--dsh").arg(lab.dsh_program());
        Running::start(command)
    };
    let mut first = start();
    first.says("started").await;
    first.says("Starting dsh").await;
    first.says("Connected to dsh").await;
    let phone = Phone::pair(&first.offers().await).await;
    first.says("Aning's phone has paired").await;
    let listed = phone.get("/spaces").await;
    assert_eq!(listed["spaces"][0]["id"], "default", "{listed}");
    first.stop().await;

    let mut second = start();
    second.says("started").await;
    second.says("Starting dsh").await;
    second.says("Connected to dsh").await;
    let listed = phone.get("/spaces").await;
    assert_eq!(listed["spaces"][0]["id"], "default", "{listed}");
    // With a device paired it shows no code: nothing is left to say.
    second.stop().await;
}
