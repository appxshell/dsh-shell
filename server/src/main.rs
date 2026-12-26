//! The DSH Shell server. It holds or connects to the user's dsh; what carries the apps' calls to our plugin inside it is
//! there, and waits for link to bring them.

use std::{ffi::OsString, io, pin::pin, process::ExitCode};

use clap::Parser;
use dsh_protocol::{A2A_VERSION, DSH_VERSION};
use dsh_shell_server::{
    dsh::{Dsh, DshError, DshEvent, DshSource, dsh_folder},
    relay,
};
use tokio::process::Command;

/// npm installs commands as `.cmd` files on Windows.
const DSH: &str = if cfg!(windows) { "dsh.cmd" } else { "dsh" };

/// The DSH Shell server: runs beside your dsh and connects the DSH Shell apps to it.
///
/// It connects to the dsh that is running when the DSH Shell plugin is installed in it, and starts one otherwise.
///
/// Built on DeepSeek Harness; not an official DeepSeek product.
#[derive(Parser)]
#[command(version)]
struct Args {
    /// The dsh to start when none is running.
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
    let folder = dsh_folder().ok_or("can't tell which folder is this user's own")?;
    let open = async {
        match Dsh::open(DshSource::Connect(folder)).await {
            Err(DshError::NotRunning) => {
                println!("Starting dsh, because none with the DSH Shell plugin is running");
                Dsh::open(DshSource::Hold(Command::new(&args.dsh))).await
            }
            opened => opened,
        }
    };

    let mut stop = pin!(stop_requested());
    let (dsh, mut events) = tokio::select! {
        stop = &mut stop => return stop,
        opened = open => opened.map_err(|error| error.to_string())?,
    };
    greet(&dsh).await;

    let ended = loop {
        tokio::select! {
            stop = &mut stop => break stop,
            event = events.recv() => match event {
                Some(DshEvent::Offline(error)) => {
                    eprintln!("dsh is offline: {error}");
                }
                Some(DshEvent::Online) => greet(&dsh).await,
                // Nothing to carry them to yet.
                Some(DshEvent::Announced { .. } | DshEvent::Asked(_) | DshEvent::Withdrawn { .. }) => {}
                None => break Err("the connection to dsh ended".into()),
            },
        }
    };
    dsh.stop().await;
    ended
}

/// Says that dsh is there, and whether it can serve the apps.
async fn greet(dsh: &Dsh) {
    println!("Connected to dsh");
    // Nothing to carry the stream to yet.
    if let Err(error) = relay::sync(dsh).await {
        eprintln!("The apps can't use this dsh: {error}");
    }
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
