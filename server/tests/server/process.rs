//! The server as a process: how it starts, holds dsh and stops.

use std::process::{Command, Stdio};

use crate::lab::{self, Lab, PATIENCE};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, BufReader},
    process::{Child, ChildStdout},
    time::timeout,
};

fn server() -> Command {
    let mut server = Command::new(env!("CARGO_BIN_EXE_dsh-shell-server"));
    server.env_remove("DSH_SHELL_DSH_URL");
    server
}

#[test]
fn it_tells_its_version() {
    let output = server().arg("--version").output().unwrap();
    assert!(output.status.success());
    let expected = format!("dsh-shell-server {}\n", env!("CARGO_PKG_VERSION"));
    assert_eq!(String::from_utf8(output.stdout).unwrap(), expected);
}

#[test]
fn it_says_when_it_cannot_reach_dsh() {
    let output = server().args(["--dsh", "no-such-dsh"]).output().unwrap();
    assert!(!output.status.success());
    let said = String::from_utf8(output.stderr).unwrap();
    assert!(said.contains("dsh can't be started"), "{said}");

    let address = "http://example.com/?token=s3cret";
    let output = server().env("DSH_SHELL_DSH_URL", address).output().unwrap();
    assert!(!output.status.success());
    let said = String::from_utf8(output.stderr).unwrap();
    assert!(
        said.contains("DSH_SHELL_DSH_URL: expected the address"),
        "{said}"
    );
    assert!(!said.contains("s3cret"), "{said}");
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
        let mut line = String::new();
        timeout(PATIENCE, self.output.read_line(&mut line))
            .await
            .unwrap()
            .unwrap();
        assert!(line.contains(expected), "{line:?} instead of {expected:?}");
    }
}

/// What systemd sends to stop a service, and what the desktop app will send when it quits.
#[cfg(unix)]
#[tokio::test]
async fn it_stops_with_the_dsh_it_started() {
    let lab = Lab::new(&["--sequence", "success"]).await;
    let mut command = server();
    command.arg("--dsh").arg(lab.dsh_program());
    let mut server = Running::start(command);
    server.says("started").await;
    server.says("Connected to dsh").await;
    assert!(lab::runs(&lab.pid()));

    lab::kill(&server.process.id().unwrap().to_string(), "TERM");
    let mut rest = String::new();
    timeout(PATIENCE, server.output.read_to_string(&mut rest))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(rest, "DSH Shell server stopped\n");
    assert!(server.process.wait().await.unwrap().success());
    assert!(!lab::runs(&lab.pid()));
}
