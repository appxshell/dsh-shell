//! What a computer lacks for dsh to work with us, and giving it what we can: our plugin, which comes with the host, and the
//! person's model key, which only dsh keeps. dsh itself, Node.js and pnpm are the person's to install.

mod key;
mod plugin;
mod programs;
#[cfg(unix)]
mod search_path;

use thiserror::Error;

pub(crate) use key::keep as keep_key;
pub(crate) use plugin::{add as add_plugin, refresh as refresh_plugin};
pub(crate) use programs::{Lacking, Programs};

use crate::dsh::DshError;

/// What came with the host at build time.
mod brought {
    include!(concat!(env!("OUT_DIR"), "/plugin.rs"));
}

/// Why dsh didn't get the plugin or the key. No message holds the key.
#[derive(Debug, Error)]
pub enum SetupError {
    #[error("dsh didn't take the plugin: {0}")]
    PluginNotAdded(String),
    #[error("DeepSeek refuses this key")]
    KeyRefused,
    #[error("the key couldn't be tried: {0}")]
    KeyNotTried(String),
    #[error(transparent)]
    Dsh(#[from] DshError),
}
