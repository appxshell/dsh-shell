//! The DSH Shell server. It holds or connects to the user's dsh, and lets the person's paired devices reach our plugin
//! inside it over link.

use std::{
    ffi::OsString,
    io::{self, IsTerminal},
    path::PathBuf,
    pin::pin,
    process::ExitCode,
    sync::Arc,
    thread,
};

use clap::Parser;
use dsh_protocol::{A2A_VERSION, DSH_VERSION};
use dsh_shell_server::{
    dsh::{Dsh, DshError, DshEvent, DshSource, dsh_folder},
    link::{self, LinkOptions},
    relay, session,
};
use futures_util::{StreamExt, stream::FuturesUnordered};
use tokio::{process::Command, sync::mpsc};
use xshell_link_rust::{Host, iroh::RelayUrl};

/// npm installs commands as `.cmd` files on Windows.
const DSH: &str = if cfg!(windows) { "dsh.cmd" } else { "dsh" };
/// Our own. It sees which devices connect and when, never what they say.
const RELAY: &str = "https://relay.link.xshell.app";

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

    /// What your devices show this server as. This computer's name if not given.
    #[arg(long)]
    name: Option<String>,

    /// Show a pairing code at start even if a device has already paired.
    #[arg(long)]
    pair: bool,

    /// The relay that your devices reach this server through when they can't directly. Give it again for more.
    #[arg(long, value_name = "URL", default_value = RELAY)]
    relay: Vec<RelayUrl>,

    /// Use no relay: only devices that can reach this computer directly connect, usually those on the same network.
    #[arg(long, conflicts_with = "relay")]
    no_relay: bool,

    /// The folder for this server's key and the devices it trusts. Losing it is losing every pairing.
    #[arg(long, value_name = "FOLDER")]
    state_folder: Option<PathBuf>,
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
    const NO_FOLDER: &str = "can't tell which folder is this user's own";
    let folder = dsh_folder().ok_or(NO_FOLDER)?;
    let options = LinkOptions {
        state_folder: args
            .state_folder
            .or_else(link::state_folder)
            .ok_or(NO_FOLDER)?,
        name: args.name.unwrap_or_else(link::computer_name),
        relays: if args.no_relay {
            Vec::new()
        } else {
            args.relay
        },
    };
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
    let (dsh, events) = tokio::select! {
        stop = &mut stop => return stop,
        opened = open => opened.map_err(|error| error.to_string())?,
    };
    let dsh = Arc::new(dsh);
    greet(&dsh).await;

    let ended = match link::start(options).await {
        Ok(host) => {
            host.serve(session::service(Arc::clone(&dsh)));
            let ended = tokio::select! {
                stop = stop => stop,
                () = pair(&host, args.pair) => unreachable!("it waits for the next Enter"),
                () = watch(&dsh, events) => Err("the connection to dsh ended".into()),
            };
            host.stop().await;
            ended
        }
        Err(error) => Err(error.to_string()),
    };
    dsh.stop().await;
    ended
}

/// Tells the person how it stands with dsh, until the connection to it ends for good.
async fn watch(dsh: &Dsh, mut events: mpsc::Receiver<DshEvent>) {
    while let Some(event) = events.recv().await {
        match event {
            DshEvent::Offline(error) => eprintln!("dsh is offline: {error}"),
            DshEvent::Online => greet(dsh).await,
            // The plugin tells the apps of what waits for a person.
            DshEvent::Announced { .. } | DshEvent::Asked(_) | DshEvent::Withdrawn { .. } => {}
        }
    }
}

/// Offers to pair a device when none has or the person asks at start, and again with each press of Enter.
async fn pair(host: &Host, asked: bool) {
    let mut offers = FuturesUnordered::new();
    if asked || host.devices().is_empty() {
        offers.push(link::offer(host));
    }
    let mut enter = enter_pressed();
    loop {
        tokio::select! {
            Some(()) = enter.recv() => offers.push(link::offer(host)),
            Some(()) = offers.next() => {}
            else => std::future::pending().await,
        }
    }
}

/// Hears each press of Enter, when a person is there to press it.
fn enter_pressed() -> mpsc::Receiver<()> {
    let (pressed, enter) = mpsc::channel(1);
    if io::stdin().is_terminal() {
        // A thread of its own: a read from the terminal can't be called off, and would keep the program from ending.
        thread::spawn(move || {
            while io::stdin()
                .read_line(&mut String::new())
                .is_ok_and(|read| read > 0)
            {
                if pressed.blocking_send(()).is_err() {
                    break;
                }
            }
        });
    }
    enter
}

/// Says that dsh is there, and whether it can serve the apps.
async fn greet(dsh: &Dsh) {
    println!("Connected to dsh");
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
