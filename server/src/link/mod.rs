//! The link host: how this server is reached from a person's devices, and how a device is let in. link does both; here is
//! what it is told, and what the person at the terminal sees of it.

use std::{
    path::PathBuf,
    time::{Duration, SystemTime},
};

use dsh_protocol::LINK_PROTOCOL;
use link_core::{
    Host, HostConfig, KeyStore, StartError,
    iroh::{RelayMode, RelayUrl},
};

/// How long a pairing link lets a device in: time to fetch the phone, and little for anyone else who sees it.
const LIFETIME: Duration = Duration::from_secs(5 * 60);

pub struct LinkOptions {
    /// Holds this server's key and the devices it trusts. Only this server's user may open it.
    pub state_folder: PathBuf,
    /// What devices show this server as.
    pub name: String,
    /// Where devices elsewhere reach this server. With none, only those that can reach this computer directly do.
    pub relays: Vec<RelayUrl>,
}

/// The state folder when the person names none. `None` when the system doesn't tell where it belongs.
pub fn state_folder() -> Option<PathBuf> {
    let data = dirs::state_dir().or_else(dirs::data_local_dir)?;
    Some(data.join("dsh-shell").join("link"))
}

/// This computer's own name, as far as a person knows it.
pub fn computer_name() -> String {
    let name = gethostname::gethostname().to_string_lossy().into_owned();
    // macOS adds it for the local network.
    let name = name.strip_suffix(".local").unwrap_or(&name).trim();
    if name.is_empty() { "DSH Shell" } else { name }.into()
}

/// Lets paired devices connect from now on.
pub async fn start(options: LinkOptions) -> Result<Host, StartError> {
    let relays = if options.relays.is_empty() {
        RelayMode::Disabled
    } else {
        RelayMode::custom(options.relays)
    };
    Host::start(HostConfig {
        state_folder: options.state_folder,
        key_store: KeyStore::File,
        name: options.name,
        relays,
        next_relays: Vec::new(),
        announce_locally: true,
        discovery: None,
        // The page isn't on DSH's site yet, so a link is text to paste.
        pairing_page: None,
        alpns: vec![LINK_PROTOCOL.into()],
    })
    .await
}

/// Shows a pairing link in the terminal, and waits for what becomes of it.
pub async fn offer(host: &Host) {
    let invitation = host.invite(LIFETIME).await;
    let minutes = LIFETIME.as_secs() / 60;
    println!("To pair a device, paste this in DSH Shell there within {minutes} minutes:");
    println!("{}", invitation.link());
    if invitation.local_only() {
        println!("No relay is connected, so only a device on the same network can use it.");
    }
    match invitation.paired().await {
        Some(device) => println!("{} has paired", device.name),
        None if SystemTime::now() < invitation.expires() => {} // The host is stopping.
        None => println!(
            "The pairing link has expired. Press Enter for a new one, or start again with --pair."
        ),
    }
}
