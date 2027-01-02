use std::{error::Error, ffi::OsString, io, pin::pin};

use clap::Args;
use dsh_host::{Host, HostConfig, xshell_link::iroh::RelayUrl};

use super::status::in_words;

#[derive(Args)]
pub struct Options {
    /// The dsh to start when none with the DSH Shell plugin is running. The one in PATH if not given
    #[arg(long, value_name = "PROGRAM")]
    pub dsh: Option<OsString>,

    /// What your devices show this computer as. Its own name if not given
    #[arg(long)]
    pub name: Option<String>,

    /// The relay that your devices reach this computer through when they can't directly. Ours if not given; give it
    /// again for more
    #[arg(long, value_name = "URL")]
    pub relay: Vec<RelayUrl>,

    /// Use no relay: only devices that can reach this computer directly connect, usually those on the same network
    #[arg(long, conflicts_with = "relay")]
    pub no_relay: bool,
}

impl Options {
    /// What is usual, but for what the person has chosen.
    pub fn onto(self, mut config: HostConfig) -> HostConfig {
        if let Some(dsh) = self.dsh {
            config.dsh = dsh;
        }
        if let Some(name) = self.name {
            config.name = name;
        }
        if self.no_relay || !self.relay.is_empty() {
            config.relays = self.relay;
        }
        config
    }
}

/// Holds the host until someone asks the program to end, and says how things stand.
pub async fn run(config: HostConfig) -> Result<(), Box<dyn Error>> {
    println!("DSH Shell {}", env!("CARGO_PKG_VERSION"));
    let mut stop = pin!(stop_requested());
    let host = tokio::select! {
        stop = &mut stop => return Ok(stop?),
        started = Host::start(config) => started?,
    };

    let mut changes = host.changes();
    if host.devices().is_empty() {
        println!("No device has paired. `dsh-shell pair` shows a code for one");
    }
    let mut said = None;
    let ended = loop {
        let status = host.status();
        if said.as_ref() != Some(&status) {
            println!("{}", in_words(&status));
            said = Some(status);
        }
        tokio::select! {
            stop = &mut stop => break stop,
            _ = changes.next() => {}
        }
    };
    host.stop().await;
    println!("Stopped");
    Ok(ended?)
}

/// Returns when the person presses Ctrl-C, or when the system asks the process to end.
async fn stop_requested() -> io::Result<()> {
    use tokio::signal::unix::{SignalKind, signal};

    let mut terminate = signal(SignalKind::terminate())?;
    tokio::select! {
        interrupted = tokio::signal::ctrl_c() => interrupted,
        _ = terminate.recv() => Ok(()),
    }
}
