use std::{
    ffi::OsStr,
    io,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use tokio::{fs, time::timeout};

use super::{Programs, SetupError, brought::FILES};

const NAME: &str = "@appxshell/dsh-plugin";
/// It is on this computer already, and nothing is fetched for it.
const ADDED_WITHIN: Duration = Duration::from_secs(120);

/// Where dsh finds the plugin: in its own folder, which is there for as long as dsh's configuration, and not in an app that
/// can be moved.
fn folder(dsh_folder: &Path) -> PathBuf {
    dsh_folder.join("dsh-shell/plugin")
}

/// Adds the plugin that came with this host to dsh, by dsh's own command, in place of any other copy of it. A dsh that is
/// running takes it up by itself, unless it has another version of it loaded.
pub(crate) async fn add(programs: &Programs, dsh_folder: &Path) -> Result<(), SetupError> {
    let folder = folder(dsh_folder);
    if let Err(error) = write(&folder).await {
        return Err(SetupError::PluginNotAdded(error.to_string()));
    }
    // dsh leaves a plugin that it knows as it is, also one that is switched off. Without one, this fails, and no harm done.
    let _ = plugin_command(programs, "remove", NAME.as_ref()).await;
    plugin_command(programs, "add", folder.as_os_str()).await
}

/// Brings the copy that an older host has put there up to date, before a dsh is started that loads it. The person agreed to
/// that when they let the plugin be added.
pub(crate) async fn refresh(dsh_folder: &Path) {
    let folder = folder(dsh_folder);
    if !fs::try_exists(&folder).await.unwrap_or(false) {
        return;
    }
    for (name, text) in FILES {
        if fs::read_to_string(folder.join(name)).await.ok().as_deref() != Some(*text) {
            // The older one may still do. If not, its versions tell.
            let _ = write(&folder).await;
            return;
        }
    }
}

async fn write(folder: &Path) -> io::Result<()> {
    for (name, text) in FILES {
        let file = folder.join(name);
        fs::create_dir_all(file.parent().expect("it is in the folder")).await?;
        fs::write(file, text).await?;
    }
    Ok(())
}

async fn plugin_command(programs: &Programs, verb: &str, what: &OsStr) -> Result<(), SetupError> {
    let mut command = programs.dsh();
    command
        .args(["plugin", "--profile", "web", verb])
        .arg(what)
        .stdin(Stdio::null())
        .kill_on_drop(true);
    let failed = |why: String| SetupError::PluginNotAdded(why);
    let ran = timeout(ADDED_WITHIN, command.output()).await;
    let output = ran
        .map_err(|_| failed("it took too long".into()))?
        .map_err(|error| failed(error.to_string()))?;
    if output.status.success() {
        return Ok(());
    }
    let said = [output.stdout, output.stderr].concat();
    Err(failed(String::from_utf8_lossy(&said).trim().into()))
}
