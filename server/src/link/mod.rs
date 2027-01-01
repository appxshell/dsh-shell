//! The link host: how this server is reached from a person's devices, and how a device is let in. link does both; here is
//! what it is told, and what the person at the terminal sees of it.

mod qr_code;

use std::{
    path::PathBuf,
    time::{Duration, SystemTime},
};

use xshell_link_rust::{
    Host, HostConfig, KeyStore, Management, StartError,
    iroh::{RelayMode, RelayUrl},
};

/// How long a pairing code lets a device in: time to fetch the phone, and little for anyone else who sees it.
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
        management: Management::Everyone,
        // The DSH protocol is requests, and those are link's own.
        alpns: Vec::new(),
    })
    .await
}

/// Shows a pairing code in the terminal, as a QR code to scan and as text to paste, and waits for what becomes of it.
pub async fn offer(host: &Host) {
    let code = host.create_code(LIFETIME).await;
    let text = code.text();
    let minutes = LIFETIME.as_secs() / 60;
    println!("To pair a device, scan this in DSH Shell there, or paste the text below it.");
    println!("It lets one device in, within {minutes} minutes.\n");
    // One too long to draw can still be pasted.
    if let Ok(picture) = qr_code::draw(text) {
        println!("{picture}");
    }
    println!("{text}\n");
    if code.local_only() {
        println!("No relay is connected, so only a device on the same network can use it.");
    }
    match code.paired().await {
        Some(device) => println!("{} has paired", device.name),
        None if SystemTime::now() < code.expires() => {} // The host is stopping.
        None => println!(
            "The pairing code has expired. Press Enter for a new one, or start again with --pair."
        ),
    }
}
