use std::{
    env,
    ffi::{OsStr, OsString},
    io,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use semver::{Version, VersionReq};
use tokio::{process::Command, time::timeout};

use super::brought::{DSH, NODE};
use super::search_path;
use crate::{
    HostConfig,
    program::{self, NODE as NODE_PROGRAM, NPM, PNPM},
};

/// dsh adds plugins with pnpm and brings none. This is the one that our plugin was added with.
const PNPM_TO_INSTALL: &str = "pnpm@10";
/// Telling its version is the first and last thing a program does then.
const ANSWERS_WITHIN: Duration = Duration::from_secs(10);

/// dsh and what it needs beside it, found the way the person's terminal finds them.
pub(crate) struct Programs {
    dsh: OsString,
    dsh_folder: PathBuf,
    /// The PATH to find them in, when ours won't do.
    path: Option<OsString>,
}

/// What the person has to install themselves, the first thing when there are several. Each command installs all that npm
/// can.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Lacking {
    /// Node.js, or a version of it that dsh runs on.
    Node,
    Dsh {
        command: String,
    },
    /// Our plugin is made for one version of dsh, which isn't this one, and dsh refuses it then. Without a command, it is this
    /// host that is too old for it.
    OtherDsh {
        version: String,
        command: Option<String>,
    },
    Pnpm {
        command: String,
    },
}

impl Programs {
    pub(crate) async fn find(config: &HostConfig) -> Self {
        let mut path = config.path.clone();
        if path.is_none() {
            let wanted = [config.dsh.as_os_str(), NODE_PROGRAM.as_ref(), PNPM.as_ref()];
            path = search_path::beyond_ours(&wanted).await;
        }
        Self {
            dsh: config.dsh.clone(),
            dsh_folder: config.dsh_folder.clone(),
            path,
        }
    }

    /// dsh, on the person's folder.
    pub(crate) fn dsh(&self) -> Command {
        let mut dsh = self.command(&self.dsh);
        dsh.env("DSH_HOME", &self.dsh_folder);
        dsh
    }

    /// Why dsh doesn't start, when that is because something isn't installed. `None` when it is for another reason.
    pub(crate) async fn lacking_to_run(&self) -> Option<Lacking> {
        match self.version(&self.dsh).await {
            Ok(version) if version == DSH => None,
            Ok(version) => Some(self.other_dsh(version).await),
            Err(_) if !self.has_node().await => Some(Lacking::Node),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                let command = self.npm_install(true, Blocked::Elsewhere).await;
                Some(Lacking::Dsh { command })
            }
            Err(_) => None,
        }
    }

    /// Why a dsh that runs can't have our plugin, likewise.
    pub(crate) async fn lacking_for_plugin(&self) -> Option<Lacking> {
        let lacking = self.lacking_to_run().await;
        if lacking.is_some() || self.runs(PNPM).await {
            return lacking;
        }
        let command = self.npm_install(false, Blocked::Elsewhere).await;
        Some(Lacking::Pnpm { command })
    }

    async fn other_dsh(&self, version: String) -> Lacking {
        let ours = Version::parse(DSH).expect("the manifest names one version");
        let newer = Version::parse(&version).is_ok_and(|theirs| theirs > ours);
        let command = if newer {
            None
        } else {
            Some(self.npm_install(true, Blocked::AsRoot).await)
        };
        Lacking::OtherDsh { version, command }
    }

    async fn has_node(&self) -> bool {
        let version = self
            .version(NODE_PROGRAM.as_ref())
            .await
            .unwrap_or_default();
        let version = Version::parse(version.trim_start_matches('v'));
        version.is_ok_and(|version| {
            NODE.split("||").any(|range| {
                VersionReq::parse(range.trim()).is_ok_and(|range| range.matches(&version))
            })
        })
    }

    /// The command that installs what npm can: dsh if it is wanted, and pnpm if it isn't there.
    async fn npm_install(&self, dsh: bool, blocked: Blocked) -> String {
        let pnpm = !self.runs(PNPM).await;
        let folder = self.says(NPM.as_ref(), &["prefix", "--global"]).await;
        let open = folder.map_or(true, |folder| can_install_into(Path::new(&folder)));
        npm_install(dsh, pnpm, (!open).then_some(blocked))
    }

    async fn runs(&self, program: &str) -> bool {
        self.version(program.as_ref()).await.is_ok()
    }

    async fn version(&self, program: &OsStr) -> io::Result<String> {
        self.says(program, &["--version"]).await
    }

    async fn says(&self, program: &OsStr, arguments: &[&str]) -> io::Result<String> {
        let asked = self
            .command(program)
            .args(arguments)
            // In a project that uses another package manager, pnpm says nothing but that.
            .current_dir(env::temp_dir())
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .output();
        let output = timeout(ANSWERS_WITHIN, asked).await??;
        if !output.status.success() {
            return Err(io::Error::other(output.status.to_string()));
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().into())
    }

    fn command(&self, program: &OsStr) -> Command {
        let mut command = program::command(program);
        if let Some(path) = &self.path {
            command.env("PATH", path);
        }
        command
    }
}

/// What to do where the person may not write in npm's folder for programs, as with the Node.js that its own installer puts
/// on a Mac.
#[derive(Clone, Copy)]
enum Blocked {
    /// Into the person's own folder, where a dsh is found as well.
    Elsewhere,
    /// What is there already was put there by someone who could, and would be found first.
    AsRoot,
}

fn npm_install(dsh: bool, pnpm: bool, blocked: Option<Blocked>) -> String {
    let (start, folder) = match blocked {
        None => ("", ""),
        Some(Blocked::Elsewhere) => ("", " --prefix ~/.local"),
        Some(Blocked::AsRoot) => ("sudo ", ""),
    };
    // By the name `npm` PowerShell finds a script, and a Windows that nobody has set up for it runs none.
    let mut command = format!("{start}{NPM} install --global{folder}");
    if dsh {
        command += &format!(" @deepseek-ai/dsh@{DSH}");
    }
    if pnpm {
        command += &format!(" {PNPM_TO_INSTALL}");
    }
    command
}

#[cfg(unix)]
fn can_install_into(folder: &Path) -> bool {
    use rustix::fs::{Access, access};

    // npm makes what isn't there yet.
    let open = |path: PathBuf| !path.exists() || access(&path, Access::WRITE_OK).is_ok();
    open(folder.join("lib/node_modules")) && open(folder.join("bin")) && open(folder.into())
}

/// It is in the person's own folder there.
#[cfg(not(unix))]
fn can_install_into(_folder: &Path) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_installs_what_is_missing_where_the_person_may() {
        let dsh = format!("@deepseek-ai/dsh@{DSH}");
        assert_eq!(
            npm_install(true, true, None),
            format!("{NPM} install --global {dsh} pnpm@10")
        );
        assert_eq!(
            npm_install(true, false, Some(Blocked::Elsewhere)),
            format!("{NPM} install --global --prefix ~/.local {dsh}")
        );
        assert_eq!(
            npm_install(true, false, Some(Blocked::AsRoot)),
            format!("sudo {NPM} install --global {dsh}")
        );
        assert_eq!(
            npm_install(false, true, None),
            format!("{NPM} install --global pnpm@10")
        );
    }

    #[test]
    fn what_came_with_the_build_can_be_compared() {
        assert!(Version::parse(DSH).is_ok(), "{DSH}");
        for range in NODE.split("||") {
            assert!(VersionReq::parse(range.trim()).is_ok(), "{NODE}");
        }
    }
}
