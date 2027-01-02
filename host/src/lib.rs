//! What makes a computer with dsh the place a person's DSH Shell works in: it holds dsh, and lets their devices in over
//! link. The desktop app and `dsh-shell` each run a [`Host`]; whatever both need is here, and how it looks is theirs.
//!
//! `link` and `control` stand on `service`, `service` on `setup` and `dsh`, and `setup` on `dsh`; nothing points back.

mod config;
#[cfg(unix)]
pub mod control;
pub mod dsh;
mod link;
mod local_http;
mod program;
pub mod service;
mod setup;

use std::{io, path::PathBuf, sync::Arc, time::Duration};

use serde_json::Value;
use thiserror::Error;
use tokio::sync::watch;
use xshell_link_rust::{ChangeError, Device, DevicePresence, PairingCode, iroh::EndpointId};

pub use config::HostConfig;
use dsh::Subscription;
use service::{CallError, Service, Status};
pub use setup::SetupError;
pub use xshell_link_rust as xshell_link;

/// A running host. One at a time has a state folder, whichever program holds it.
pub struct Host {
    service: Arc<Service>,
    link: Arc<xshell_link_rust::Host>,
    #[cfg(unix)]
    control: control::Server,
}

/// Why a host can never work as it is asked to. What may still change is a [`Status`].
#[derive(Debug, Error)]
pub enum StartError {
    #[error("DSH Shell is already running on this computer")]
    AlreadyRunning,
    #[error(transparent)]
    Link(xshell_link_rust::StartError),
    #[error("the state folder can be opened by other users. Set its mode to 700: {}", .0.display())]
    FolderShared(PathBuf),
    #[error("{}: {source}", path.display())]
    Control { path: PathBuf, source: io::Error },
}

impl From<xshell_link_rust::StartError> for StartError {
    fn from(error: xshell_link_rust::StartError) -> Self {
        match error {
            xshell_link_rust::StartError::InUse(_) => Self::AlreadyRunning,
            error => Self::Link(error),
        }
    }
}

impl Host {
    /// Lets paired devices in, and connects to dsh or starts it. It doesn't wait for dsh: [`status`](Self::status) tells
    /// how that stands.
    pub async fn start(config: HostConfig) -> Result<Self, StartError> {
        let link = link::start(&config).await?;
        #[cfg(unix)]
        let state_folder = config.state_folder.clone();
        let service = Arc::new(Service::start(config));
        link.serve(link::requests(Arc::clone(&service)));
        let link = Arc::new(link);

        #[cfg(unix)]
        let control = match control::Server::start(&state_folder, &service, &link) {
            Ok(control) => control,
            Err(error) => {
                link.stop().await;
                service.stop().await;
                return Err(error);
            }
        };
        Ok(Self {
            service,
            link,
            #[cfg(unix)]
            control,
        })
    }

    /// What stands between the person and their work.
    pub fn status(&self) -> Status {
        self.service.status()
    }

    /// Tells when the [`status`](Self::status), the [`devices`](Self::devices) or the presence of one has changed.
    pub fn changes(&self) -> Changes {
        Changes {
            status: self.service.watch(),
            devices: self.link.changes(),
        }
    }

    /// Calls a method of the DSH protocol, for the program that holds the host. Devices do it over link.
    pub async fn call(&self, method: &str, request: Value) -> Result<Value, CallError> {
        self.service.call(method, request).await
    }

    /// Opens the DSH protocol's `Sync` stream, likewise.
    pub async fn sync(&self) -> Result<Subscription, CallError> {
        self.service.sync().await
    }

    /// Adds our plugin to dsh, or puts the one that came with this host in the place of another, and returns once the
    /// [`status`](Self::status) tells how things stand with it. dsh's own configuration changes, so the person has to have
    /// agreed. A dsh that the person runs themselves and that has another version of the plugin loaded needs a new start,
    /// which is theirs to do; until then the status stays [`Status::OtherPlugin`].
    pub async fn add_plugin(&self) -> Result<(), SetupError> {
        self.service.add_plugin().await
    }

    /// Gives dsh a key for DeepSeek's models, which dsh keeps with its other credentials and nobody else does. One that
    /// DeepSeek refuses isn't kept.
    pub async fn keep_key(&self, key: &str) -> Result<(), SetupError> {
        self.service.keep_key(key).await
    }

    /// Makes a code that lets one device pair, as [`xshell_link_rust::Host::create_code`] does.
    pub async fn create_code(&self, lifetime: Duration) -> PairingCode {
        self.link.create_code(lifetime).await
    }

    /// The paired devices, the one that paired first at the front.
    pub fn devices(&self) -> Vec<Device> {
        self.link.devices()
    }

    /// Whether a device is there now; `None` when it isn't paired.
    pub fn presence(&self, device: EndpointId) -> Option<DevicePresence> {
        self.link.presence(device)
    }

    pub async fn rename(&self, device: EndpointId, name: &str) -> Result<(), ChangeError> {
        self.link.rename(device, name).await
    }

    /// Takes a device off the list, for good: to come back it has to pair again.
    pub async fn revoke(&self, device: EndpointId) -> Result<Device, ChangeError> {
        self.link.revoke(device).await
    }

    /// Says goodbye to the devices, then stops the dsh that it, or a host before it that was killed, started. One that it
    /// only connected to goes on.
    pub async fn stop(&self) {
        #[cfg(unix)]
        self.control.stop(self.link.stop()).await;
        #[cfg(not(unix))]
        self.link.stop().await;
        self.service.stop().await;
    }
}

/// Changes of a [`Host`]. Several may count as one.
pub struct Changes {
    status: watch::Receiver<Status>,
    devices: xshell_link_rust::Changes,
}

impl Changes {
    /// Waits for the next one; `false` once the host is gone.
    pub async fn next(&mut self) -> bool {
        tokio::select! {
            changed = self.status.changed() => changed.is_ok(),
            more = self.devices.next() => more,
        }
    }
}
