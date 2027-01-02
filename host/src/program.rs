//! Starting programs: dsh, and what it needs beside it.

use std::ffi::OsStr;

use tokio::process::Command;

/// npm installs commands as `.cmd` files on Windows, where a name in PATH is looked for as it is, or with `.exe`.
pub(crate) const DSH: &str = if cfg!(windows) { "dsh.cmd" } else { "dsh" };
pub(crate) const NPM: &str = if cfg!(windows) { "npm.cmd" } else { "npm" };
pub(crate) const PNPM: &str = if cfg!(windows) { "pnpm.cmd" } else { "pnpm" };
pub(crate) const NODE: &str = if cfg!(windows) { "node.exe" } else { "node" };

/// A program that the person doesn't see running.
pub(crate) fn command(program: impl AsRef<OsStr>) -> Command {
    unseen(Command::new(program))
}

/// On Windows, a program that isn't an app gets a window of its own when an app starts it. This one, and all that it
/// starts, has none.
pub(crate) fn unseen(command: Command) -> Command {
    #[cfg(windows)]
    let command = {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut command = command;
        command.creation_flags(CREATE_NO_WINDOW);
        command
    };
    command
}
