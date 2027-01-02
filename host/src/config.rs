use std::{env, ffi::OsString, path::PathBuf};

use xshell_link_rust::iroh::RelayUrl;

use crate::dsh::dsh_folder;

/// npm installs commands as `.cmd` files on Windows.
const DSH: &str = if cfg!(windows) { "dsh.cmd" } else { "dsh" };
/// Our own. It sees which devices connect and when, never what they say.
const RELAY: &str = "https://relay.link.xshell.app";
/// What dsh itself goes by when it is given another address for DeepSeek's API.
const DEEPSEEK_ELSEWHERE: &str = "DEEPSEEK_BASE_URL";
const DEEPSEEK: &str = "https://api.deepseek.com";

/// What a [`Host`](crate::Host) starts with.
pub struct HostConfig {
    /// The dsh to start when none with our plugin is running: a name to look for in PATH, or a path.
    pub dsh: OsString,
    /// The folders that dsh, and Node.js and pnpm for it, are looked for in, written as in PATH. With none, they are ours and
    /// those that the person's shell adds.
    pub path: Option<OsString>,
    /// Where DeepSeek's API answers, which a new model key is tried with.
    pub deepseek: String,
    /// The folder that dsh keeps its state in.
    pub dsh_folder: PathBuf,
    /// The file that what dsh reports goes to, such as why it failed. It stays small. With none, that goes where what this
    /// program reports does, which nobody sees of an app.
    pub dsh_log: Option<PathBuf>,
    /// What devices show this computer as.
    pub name: String,
    /// Where devices elsewhere reach this computer. With none, only those that can reach it directly do.
    pub relays: Vec<RelayUrl>,
    /// Holds this host's key, the devices it trusts, the socket that controls it and a note of the dsh it started. Losing it
    /// is losing every pairing.
    /// It must be closed to other users, and is made when it is missing.
    pub state_folder: PathBuf,
}

impl HostConfig {
    /// What suits this user on this computer. `None` when the system doesn't tell which folders are theirs.
    pub fn usual() -> Option<Self> {
        let state = dirs::state_dir().or_else(dirs::data_local_dir)?;
        Some(Self {
            dsh: DSH.into(),
            path: None,
            deepseek: env::var(DEEPSEEK_ELSEWHERE).unwrap_or_else(|_| DEEPSEEK.into()),
            dsh_folder: dsh_folder()?,
            dsh_log: None,
            name: computer_name(),
            relays: vec![RELAY.parse().expect("an address")],
            state_folder: state.join("dsh-shell"),
        })
    }
}

/// This computer's own name, as far as a person knows it.
fn computer_name() -> String {
    let name = gethostname::gethostname().to_string_lossy().into_owned();
    // macOS adds it for the local network.
    let name = name.strip_suffix(".local").unwrap_or(&name).trim();
    if name.is_empty() { "DSH Shell" } else { name }.into()
}
