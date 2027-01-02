//! Pairing codes: this host's, as TSX holds them, and one of the program that is the host in this app's place.

use std::sync::Arc;

use dsh_host::xshell_link;
use nsh_core::prelude::*;

use crate::off_engine;

/// A code that lets one device pair with this computer. Letting go of it changes nothing: it stays good until a device uses
/// it, it expires, it is cancelled or the host stops.
#[class(interface)]
pub struct PairingCode(Arc<xshell_link::PairingCode>);

impl PairingCode {
    pub(crate) fn new(code: xshell_link::PairingCode) -> Self {
        Self(Arc::new(code))
    }
}

#[class]
impl PairingCode {
    /// The code, to show as a QR code and as text to copy. Whoever sees it first can use it, so keep it out of logs.
    #[getter]
    pub fn text(&self) -> String {
        self.0.text().to_owned()
    }

    /// Whether only a device that can reach this computer directly can use it, since no relay is connected.
    #[getter]
    pub fn local_only(&self) -> bool {
        self.0.local_only()
    }

    /// Waits until a device has paired with it, and resolves with that device's name; with `null` when it has ended unused.
    pub async fn paired(this: Instance<PairingCode>) -> Option<String> {
        let code = this.with(|code| Arc::clone(&code.0));
        off_engine(async move { code.paired().await })
            .await
            .map(|device| device.name)
    }

    /// Ends it now. A device whose pairing has already begun still gets in.
    pub fn cancel(&self) {
        self.0.cancel();
    }
}

/// A code of another program that is the host on this computer. It is good until this app has used it or it expires.
#[cfg(unix)]
pub(crate) async fn of_running() -> Result<String, JsError> {
    use dsh_host::{HostConfig, control::Control};

    use crate::failure::{failed, no_home};

    let config = HostConfig::usual().ok_or_else(no_home)?;
    let offered = Control::new(&config.state_folder).create_code().await;
    let offered = offered.map_err(|error| failed(error, "ERR_HOST_NO_CODE"))?;
    let text = offered.text.clone();
    // Let go of, it would end.
    tokio::spawn(offered.paired());
    Ok(text)
}

/// Nothing but the app is a host on Windows.
#[cfg(not(unix))]
pub(crate) async fn of_running() -> Result<String, JsError> {
    Err(crate::failure::not_running())
}
