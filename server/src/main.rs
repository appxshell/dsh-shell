//! The DSH Shell server. It will hold or connect to the user's dsh and carry the apps' calls to our plugin inside it;
//! so far it only starts, and stops cleanly when asked to.

use std::{io, process::ExitCode};

use clap::Parser;
use dsh_protocol::{A2A_VERSION, DSH_VERSION};

/// The DSH Shell server: runs beside your dsh and connects the DSH Shell apps to it.
///
/// Built on DeepSeek Harness; not an official DeepSeek product.
#[derive(Parser)]
#[command(version)]
struct Args {}

#[tokio::main]
async fn main() -> ExitCode {
    Args::parse();

    let version = env!("CARGO_PKG_VERSION");
    println!("DSH Shell server {version} started (DSH protocol {DSH_VERSION}, A2A {A2A_VERSION})");

    if let Err(error) = stop_requested().await {
        eprintln!("Can't listen for the signal to stop: {error}");
        return ExitCode::FAILURE;
    }
    println!("DSH Shell server stopped");
    ExitCode::SUCCESS
}

/// Returns when the person presses Ctrl-C, or when the system or the desktop app asks the process to end.
async fn stop_requested() -> io::Result<()> {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};

        let mut terminate = signal(SignalKind::terminate())?;
        tokio::select! {
            interrupted = tokio::signal::ctrl_c() => interrupted,
            _ = terminate.recv() => Ok(()),
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await
}
