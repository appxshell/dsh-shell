//! What `dsh-shell` is told, and what it says.

mod devices;
mod pair;
mod qr_code;
mod run;
mod service;
mod status;

use std::{path::PathBuf, process::ExitCode};

use clap::{Parser, Subcommand};
use dsh_host::{HostConfig, control::Control};

/// DSH Shell for a computer without a screen: connects the DSH Shell apps to the dsh on it.
///
/// Built on DeepSeek Harness; not an official DeepSeek product.
#[derive(Parser)]
#[command(version)]
struct Args {
    /// The folder for this computer's key and the devices it trusts. Losing it is losing every pairing.
    #[arg(long, global = true, value_name = "FOLDER")]
    state_folder: Option<PathBuf>,

    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Run in the foreground: connect to dsh, or start it, and let paired devices in
    Run(run::Options),
    /// Show a code that lets one device in
    Pair,
    /// Say whether everything works, and what is missing. Fails when something is
    Status,
    /// List the paired devices, rename or remove one
    Devices {
        #[command(subcommand)]
        change: Option<devices::Change>,
    },
    /// Run now and whenever this computer starts, as a systemd service of this user, with the options given here
    InstallService(run::Options),
}

/// Does what the command line asks for.
pub async fn run() -> ExitCode {
    let Args {
        state_folder,
        command,
    } = Args::parse();
    let Some(mut config) = HostConfig::usual() else {
        eprintln!("The system doesn't tell which folder is this user's own");
        return ExitCode::FAILURE;
    };
    if let Some(folder) = state_folder {
        config.state_folder = folder;
    }

    let control = Control::new(&config.state_folder);
    let done = match command {
        Command::Run(options) => run::run(options.onto(config)).await,
        Command::Pair => pair::pair(&control).await,
        Command::Status => status::status(&control).await,
        Command::Devices { change } => devices::devices(&control, change).await,
        Command::InstallService(options) => service::install(&options, &config.state_folder).await,
    };
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
