use std::error::Error;

use clap::Subcommand;
use dsh_host::{
    control::{Control, KnownDevice},
    xshell_link::{Device, iroh::EndpointId},
};

/// How much of a device's identity tells it from the others here.
const SHORT: usize = 10;

#[derive(Subcommand)]
pub enum Change {
    /// Change the name a device is shown by
    Rename {
        /// Its name, or the start of its id
        device: String,
        name: String,
    },
    /// Stop trusting a device. To come back it has to pair again
    Revoke {
        /// Its name, or the start of its id
        device: String,
    },
}

pub async fn devices(control: &Control, change: Option<Change>) -> Result<(), Box<dyn Error>> {
    let known = control.devices().await?;
    match change {
        None => list(&known),
        Some(Change::Rename { device, name }) => {
            control.rename(find(&known, &device)?.id, &name).await?;
        }
        Some(Change::Revoke { device }) => {
            let device = find(&known, &device)?;
            control.revoke(device.id).await?;
            println!("{} is no longer paired", device.name);
        }
    }
    Ok(())
}

fn list(known: &[KnownDevice]) {
    if known.is_empty() {
        println!("No device has paired. `dsh-shell pair` shows a code for one");
    }
    let width = known.iter().map(|known| known.device.name.chars().count());
    let width = width.max().unwrap_or(0);
    for KnownDevice { device, online } in known {
        let id = short(device.id);
        let presence = if *online { "online" } else { "offline" };
        println!("{id}  {:width$}  {presence}", device.name);
    }
}

fn short(id: EndpointId) -> String {
    let mut id = id.to_string();
    id.truncate(SHORT);
    id
}

/// The one device that the person means.
fn find<'known>(known: &'known [KnownDevice], meant: &str) -> Result<&'known Device, String> {
    let known = || known.iter().map(|known| &known.device);
    let mut found: Vec<_> = known().filter(|device| device.name == meant).collect();
    if found.is_empty() && !meant.is_empty() {
        found = known()
            .filter(|device| device.id.to_string().starts_with(meant))
            .collect();
    }
    match found[..] {
        [device] => Ok(device),
        [] => Err(format!("No paired device is called \"{meant}\"")),
        _ => Err(format!(
            "Several paired devices are called \"{meant}\". Give the id of one"
        )),
    }
}
