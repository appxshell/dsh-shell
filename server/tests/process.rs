//! The server as a process: how it starts and how it stops.

use std::process::Command;

fn server() -> Command {
    Command::new(env!("CARGO_BIN_EXE_dsh-shell-server"))
}

#[test]
fn it_tells_its_version() {
    let output = server().arg("--version").output().unwrap();
    assert!(output.status.success());
    let expected = format!("dsh-shell-server {}\n", env!("CARGO_PKG_VERSION"));
    assert_eq!(String::from_utf8(output.stdout).unwrap(), expected);
}

/// What systemd sends to stop a service, and what the desktop app will send when it quits.
#[cfg(unix)]
#[test]
fn it_stops_cleanly_when_terminated() {
    use std::{
        io::{BufRead, BufReader},
        process::Stdio,
    };

    let mut process = server().stdout(Stdio::piped()).spawn().unwrap();
    let mut lines = BufReader::new(process.stdout.take().unwrap()).lines();
    let started = lines.next().unwrap().unwrap();
    assert!(started.contains("started"), "{started}");

    let kill = Command::new("kill")
        .arg(process.id().to_string())
        .status()
        .unwrap();
    assert!(kill.success());
    assert_eq!(lines.next().unwrap().unwrap(), "DSH Shell server stopped");
    assert!(process.wait().unwrap().success());
}
