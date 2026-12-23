//! The DSH Shell server. It holds or connects to the user's dsh; carrying the apps' calls to our plugin inside it
//! waits for link.

use std::{
    env::{self, VarError},
    ffi::OsString,
    io,
    pin::pin,
    process::ExitCode,
};

use clap::Parser;
use dsh_protocol::{A2A_VERSION, DSH_VERSION};
use dsh_shell_server::dsh::{Dsh, DshEvent, DshSource};
use tokio::process::Command;

/// An environment variable and not an option: every user of the computer can read a program's arguments, and the
/// address holds the token that opens dsh.
const DSH_URL: &str = "DSH_SHELL_DSH_URL";

/// npm installs commands as `.cmd` files on Windows.
const DSH: &str = if cfg!(windows) { "dsh.cmd" } else { "dsh" };

/// The DSH Shell server: runs beside your dsh and connects the DSH Shell apps to it.
///
/// Built on DeepSeek Harness; not an official DeepSeek product.
#[derive(Parser)]
#[command(version, after_help = format!(
    "To connect to a dsh that is already running instead, set {DSH_URL} to the address it printed when it started \
     (http://127.0.0.1:<port>/?token=<token>)."
))]
struct Args {
    /// The dsh to start.
    #[arg(long, value_name = "PROGRAM", default_value = DSH)]
    dsh: OsString,
}

#[tokio::main]
async fn main() -> ExitCode {
    let args = Args::parse();

    let version = env!("CARGO_PKG_VERSION");
    println!("DSH Shell server {version} started (DSH protocol {DSH_VERSION}, A2A {A2A_VERSION})");

    match run(args).await {
        Ok(()) => {
            println!("DSH Shell server stopped");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("DSH Shell server stopped: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run(args: Args) -> Result<(), String> {
    let source = match env::var(DSH_URL) {
        Ok(url) => DshSource::Connect(url.parse().map_err(|error| format!("{DSH_URL}: {error}"))?),
        Err(VarError::NotPresent) => DshSource::Hold(Command::new(&args.dsh)),
        Err(error) => return Err(format!("{DSH_URL}: {error}")),
    };

    let mut stop = pin!(stop_requested());
    let (dsh, mut events) = tokio::select! {
        stop = &mut stop => return stop,
        opened = Dsh::open(source) => opened.map_err(|error| error.to_string())?,
    };
    println!("Connected to dsh");

    let mut lost = None;
    let ended = loop {
        tokio::select! {
            stop = &mut stop => break stop,
            event = events.recv() => match event {
                Some(DshEvent::Offline(error)) => {
                    eprintln!("dsh is offline: {error}");
                    lost = Some(error);
                }
                Some(DshEvent::Online) => println!("Connected to dsh"),
                // Nothing to carry them to yet.
                Some(DshEvent::Announced { .. } | DshEvent::Asked(_) | DshEvent::Withdrawn { .. }) => {}
                None => break Err(lost.map_or("the connection to dsh ended".into(), |error| error.to_string())),
            },
        }
    };
    dsh.stop().await;
    ended
}

/// Returns when the person presses Ctrl-C, or when the system or the desktop app asks the process to end.
async fn stop_requested() -> Result<(), String> {
    async fn signalled() -> io::Result<()> {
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
    signalled()
        .await
        .map_err(|error| format!("can't listen for the signal to stop: {error}"))
}
