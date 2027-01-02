//! How another program of the same user reaches the host that is running: a socket in the state folder, both ends of it.
//! It speaks HTTP. Who may open the socket may do all that is here, so the folder is closed to other users.

mod client;
mod server;

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use xshell_link_rust::Device;

pub use client::{Control, ControlError, OfferedCode};
pub(crate) use server::Server;

/// A paired device, and whether it is there now.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnownDevice {
    #[serde(flatten)]
    pub device: Device,
    pub online: bool,
}

/// The first line of the answer to a request for a pairing code. The second is the [`Device`] that used it, or null.
#[derive(Serialize, Deserialize)]
struct Offer {
    text: String,
    #[serde(rename = "localOnly")]
    local_only: bool,
}

#[derive(Serialize, Deserialize)]
struct Renaming {
    name: String,
}

#[derive(Serialize, Deserialize)]
struct Refusal {
    message: String,
}

fn socket(state_folder: &Path) -> PathBuf {
    state_folder.join("control.sock")
}
