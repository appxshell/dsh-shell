//! How the host is reached from a person's devices, and how a device is let in. link does both; here is what it is told,
//! and what a device can ask.

mod requests;

use xshell_link_rust::{Host, HostConfig, KeyStore, Management, StartError, iroh::RelayMode};

pub(crate) use requests::requests;

/// Lets paired devices connect from now on.
pub(crate) async fn start(config: &crate::HostConfig) -> Result<Host, StartError> {
    let relays = if config.relays.is_empty() {
        RelayMode::Disabled
    } else {
        RelayMode::custom(config.relays.iter().cloned())
    };
    Host::start(HostConfig {
        state_folder: config.state_folder.join("link"),
        key_store: KeyStore::File,
        name: config.name.clone(),
        relays,
        next_relays: Vec::new(),
        announce_locally: true,
        management: Management::Everyone,
        // The DSH protocol is requests, and those are link's own.
        alpns: Vec::new(),
    })
    .await
}
