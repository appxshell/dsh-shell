use std::path::{Path, PathBuf};

use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use tokio::fs;

use super::{
    DshError,
    running::{self, Found},
};
use crate::local_http;

/// Which dsh a host has started, written down for the host after it. One that is killed can't stop its dsh, which goes on
/// with its work; by the note the next one tells it from a dsh that the person started, which isn't the host's to stop.
#[derive(Debug, Clone)]
pub struct Note {
    file: PathBuf,
    dsh_folder: PathBuf,
}

/// The address says which one it is: its port was free when dsh started, and the plugin's file of the same address is there
/// for as long as that dsh runs. The process that was started may be a launcher, and not dsh itself.
#[derive(Serialize, Deserialize)]
struct Noted {
    origin: String,
}

impl Note {
    /// The one that hosts on this state folder leave about the dsh on that folder.
    pub fn new(state_folder: &Path, dsh_folder: &Path) -> Self {
        Self {
            file: state_folder.join("dsh.json"),
            dsh_folder: dsh_folder.into(),
        }
    }

    /// Whether the dsh that is written down still runs.
    pub async fn is_current(&self) -> bool {
        let Ok(http) = local_http::client().build() else {
            return false;
        };
        !matches!(self.dsh(&http).await, Err(DshError::NotRunning))
    }

    /// The dsh that is written down. It is [`DshError::NotRunning`] only when it is gone for certain.
    pub(super) async fn dsh(&self, http: &Client) -> Result<Found, DshError> {
        let noted = fs::read(&self.file).await.ok();
        let noted: Option<Noted> = noted.and_then(|text| serde_json::from_slice(&text).ok());
        let origin = noted.and_then(|noted| noted.origin.parse().ok());
        running::find_at(http, &self.dsh_folder, &origin.ok_or(DshError::NotRunning)?).await
    }

    pub(super) async fn write(&self, origin: &Url) {
        let noted = Noted {
            origin: origin.to_string(),
        };
        let text = serde_json::to_string(&noted).expect("plain data");
        // Without it, a host after one that was killed uses this dsh and leaves it running: no reason to do without dsh.
        let _ = fs::write(&self.file, text).await;
    }

    pub(super) async fn remove(&self) {
        // One that stays names a dsh that is gone, which whoever reads it finds out.
        let _ = fs::remove_file(&self.file).await;
    }
}
