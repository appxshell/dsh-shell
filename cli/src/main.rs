//! DSH Shell for a computer without a screen: it runs the host that the desktop app has in itself, and controls the one
//! that is running. What it does is in `dsh-host`; what it is told and what it says are in `commands`.

use std::process::ExitCode;

#[cfg(unix)]
mod commands;

#[cfg(unix)]
#[tokio::main]
async fn main() -> ExitCode {
    commands::run().await
}

/// There is nothing to control it with: a host is reached through a Unix socket.
#[cfg(not(unix))]
fn main() -> ExitCode {
    eprintln!("dsh-shell runs on Linux and macOS. On Windows, use the desktop app");
    ExitCode::FAILURE
}
