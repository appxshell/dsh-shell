//! The systemd service of the user, which runs the host whenever the computer does.

use std::{
    env,
    error::Error,
    fs,
    path::{Path, absolute},
};

use tokio::process::Command;

use crate::run::Options;

const NAME: &str = "dsh-shell.service";

pub async fn install(options: &Options, state_folder: &Path) -> Result<(), Box<dyn Error>> {
    // Asked first, so that nothing is written where there is no systemd.
    systemctl(&["show-environment"]).await?;

    let program = env::current_exe()?;
    let command = command(&program, options, state_folder)?;
    // dsh and its Node.js are often where only the person's shell looks.
    let environment: Vec<_> = ["PATH", "DSH_HOME"]
        .into_iter()
        .filter_map(|name| Some((name, env::var(name).ok()?)))
        .collect();
    let folder = dirs::config_dir()
        .ok_or("The system doesn't tell which folder is this user's own")?
        .join("systemd/user");
    fs::create_dir_all(&folder)?;
    let path = folder.join(NAME);
    fs::write(&path, unit(&command, &environment))?;

    systemctl(&["daemon-reload"]).await?;
    systemctl(&["enable", NAME]).await?;
    // Also when it runs already, with the options of before.
    systemctl(&["restart", NAME]).await?;
    println!("DSH Shell runs as the service {}", path.display());
    println!(
        "`dsh-shell status` says how it is doing, and `journalctl --user -u dsh-shell` what it did"
    );

    // Without it, a user's services end when they log out and start when they log in.
    let lingers = Command::new("loginctl").arg("enable-linger").output().await;
    if !lingers.is_ok_and(|lingers| lingers.status.success()) {
        println!(
            "It stops when you log out. To keep it running: sudo loginctl enable-linger $USER"
        );
    }
    Ok(())
}

async fn systemctl(arguments: &[&str]) -> Result<(), String> {
    let output = Command::new("systemctl")
        .arg("--user")
        .args(arguments)
        .output()
        .await
        .map_err(|error| format!("This needs systemd, and systemctl can't be run: {error}"))?;
    if output.status.success() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&output.stderr);
    Err(format!("systemctl {}: {}", arguments[0], said.trim()))
}

/// What the service runs: only what the person chose, so that what is usual can change with a later version.
fn command(
    program: &Path,
    options: &Options,
    state_folder: &Path,
) -> Result<Vec<String>, Box<dyn Error>> {
    let text = |path: &Path| {
        let text = path.to_str().map(str::to_owned);
        text.ok_or_else(|| format!("{} isn't text that systemd can read", path.display()))
    };
    let mut command = vec![text(program)?, "run".into()];
    command.extend(["--state-folder".into(), text(&absolute(state_folder)?)?]);
    if let Some(dsh) = &options.dsh {
        let dsh = Path::new(dsh);
        // A name alone is looked for in PATH.
        let named = dsh.components().count() == 1;
        let dsh = if named { dsh.into() } else { absolute(dsh)? };
        command.extend(["--dsh".into(), text(&dsh)?]);
    }
    if let Some(name) = &options.name {
        command.extend(["--name".into(), name.clone()]);
    }
    for relay in &options.relay {
        command.extend(["--relay".into(), relay.to_string()]);
    }
    if options.no_relay {
        command.push("--no-relay".into());
    }
    Ok(command)
}

fn unit(command: &[String], environment: &[(&str, String)]) -> String {
    // `$` stands for a variable in a command, and for itself in the environment.
    let command: Vec<_> = command
        .iter()
        .map(|word| quoted(word).replace('$', "$$"))
        .collect();
    let command = command.join(" ");
    let environment: String = environment
        .iter()
        .map(|(name, value)| format!("Environment={}\n", quoted(&format!("{name}={value}"))))
        .collect();
    // `mixed`: dsh is asked to stop by us, once the devices have been told.
    format!(
        "[Unit]\n\
         Description=DSH Shell\n\
         \n\
         [Service]\n\
         {environment}\
         ExecStart={command}\n\
         Restart=on-failure\n\
         RestartSec=5\n\
         KillMode=mixed\n\
         \n\
         [Install]\n\
         WantedBy=default.target\n"
    )
}

/// A word as systemd reads it back.
fn quoted(word: &str) -> String {
    let word = word
        .replace('\\', r"\\")
        .replace('"', r#"\""#)
        .replace('\n', r"\n")
        .replace('%', "%%");
    format!("\"{word}\"")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_service_runs_what_the_person_chose() {
        let options = Options {
            dsh: Some("dsh".into()),
            name: Some("The \"$5\" box, 100%".into()),
            relay: vec!["https://relay.example.com".parse().unwrap()],
            no_relay: false,
        };
        let command = command(Path::new("/opt/dsh shell"), &options, Path::new("/state")).unwrap();
        let unit = unit(&command, &[("PATH", "/a b:/$c".into())]);
        let expected = [
            r#"Environment="PATH=/a b:/$c""#,
            r#"ExecStart="/opt/dsh shell" "run" "--state-folder" "/state" "--dsh" "dsh" "--name" "The \"$$5\" box, 100%%" "--relay" "https://relay.example.com/""#,
        ];
        for line in expected {
            assert!(unit.lines().any(|written| written == line), "{unit}");
        }
    }
}
