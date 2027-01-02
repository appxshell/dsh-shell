//! Where dsh and the Node.js it runs on are found when our own PATH doesn't have them. A program that was opened from the
//! Finder or a desktop's menu has the system's PATH, and not what the person's shell adds to it. On Windows it has the one
//! of the moment it was opened, and not what an installer has added since.

use std::{
    env,
    ffi::{OsStr, OsString},
    io::{self, IsTerminal},
    path::Path,
};

#[cfg(windows)]
use registry as terminal;
#[cfg(unix)]
use shell as terminal;

/// The PATH to start `programs` with: ours, then the one that a terminal opened now has, then the usual folders. `None`
/// when ours will do.
pub(super) async fn beyond_ours(programs: &[&OsStr]) -> Option<OsString> {
    let ours = env::var_os("PATH").unwrap_or_default();
    // A terminal has given us its PATH already, and a second shell on it would get in the way.
    if programs.iter().all(|program| has(&ours, program)) || io::stdin().is_terminal() {
        return None;
    }
    let theirs = terminal::path().await;
    let home = env::home_dir().unwrap_or_default();
    let usual = terminal::USUAL.iter().map(|folder| home.join(folder));
    let folders = env::split_paths(&ours)
        .chain(env::split_paths(&theirs))
        .chain(usual)
        .filter(|folder| folder.is_absolute());
    env::join_paths(folders).ok()
}

/// Whether `program` is in one of the folders of `path`. One that is given with its folder isn't looked for.
fn has(path: &OsStr, program: &OsStr) -> bool {
    Path::new(program).components().count() > 1
        || env::split_paths(path).any(|folder| folder.join(program).is_file())
}

/// A login shell, which reads the person's own files.
#[cfg(unix)]
mod shell {
    use std::{
        env,
        ffi::{OsStr, OsString},
        os::unix::ffi::OsStrExt,
        path::{Path, PathBuf},
        process::Stdio,
        time::Duration,
    };

    use tokio::time::timeout;

    use crate::program;

    /// The person's files can do anything.
    const WITHIN: Duration = Duration::from_secs(10);
    /// Where installers put programs without a word to the shell, the last in the person's own folder.
    pub(super) const USUAL: [&str; 3] = ["/opt/homebrew/bin", "/usr/local/bin", ".local/bin"];

    pub(super) async fn path() -> OsString {
        match env::var_os("SHELL").map(PathBuf::from) {
            Some(shell) => of(&shell).await.unwrap_or_default(),
            None => OsString::new(),
        }
    }

    /// The PATH that a shell sets up. Nothing else of what it says is kept.
    pub(super) async fn of(shell: &Path) -> Option<OsString> {
        let asked = program::command(shell)
            .args(["-ilc", "/usr/bin/env"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .output();
        let said = timeout(WITHIN, asked).await.ok()?.ok()?.stdout;
        // The person's files may print something first.
        let path = said
            .split(|&byte| byte == b'\n')
            .filter_map(|line| line.strip_prefix(b"PATH="))
            .next_back()?;
        Some(OsStr::from_bytes(path).into())
    }
}

/// The registry, where installers write PATH for the whole computer and for this user.
#[cfg(windows)]
mod registry {
    use std::{env, ffi::OsString};

    use windows_registry::{CURRENT_USER, Key, LOCAL_MACHINE};

    /// Node.js's own installer adds npm's folder for programs as well.
    pub(super) const USUAL: [&str; 0] = [];

    const OF_COMPUTER: &str = r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment";
    const OF_USER: &str = "Environment";

    /// Asynchronous as the shell's is.
    pub(super) async fn path() -> OsString {
        let read = |root: &Key, place| root.open(place)?.get_string("Path");
        let parts = [
            read(LOCAL_MACHINE, OF_COMPUTER),
            read(CURRENT_USER, OF_USER),
        ];
        let paths: Vec<_> = parts.into_iter().flatten().collect();
        expanded(&paths.join(";"), |name| env::var(name).ok()).into()
    }

    /// With the values of the variables that are named in it, as in `%USERPROFILE%\bin`.
    pub(super) fn expanded(text: &str, value: impl Fn(&str) -> Option<String>) -> String {
        let mut parts = text.split('%');
        let mut done: String = parts.next().unwrap_or_default().into();
        // Whether the last `%` may begin a name: one that has ended a name doesn't.
        let mut begins = true;
        let mut parts = parts.peekable();
        while let Some(part) = parts.next() {
            if begins
                && parts.peek().is_some()
                && let Some(value) = value(part)
            {
                done += &value;
                begins = false;
            } else {
                if begins {
                    done.push('%');
                }
                done += part;
                begins = true;
            }
        }
        done
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[cfg(unix)]
    #[tokio::test]
    async fn a_login_shell_tells_its_path_whatever_else_it_says() {
        use std::os::unix::fs::PermissionsExt;

        let folder = tempfile::tempdir().unwrap();
        let shell = folder.path().join("shell");
        let script = "#!/bin/sh\n[ \"$1\" = -ilc ] || exit 1\necho Welcome\nPATH=/of/theirs:/bin exec /bin/sh -c \"$2\"\n";
        fs::write(&shell, script).unwrap();
        fs::set_permissions(&shell, fs::Permissions::from_mode(0o755)).unwrap();

        assert_eq!(shell::of(&shell).await.unwrap(), "/of/theirs:/bin");
        assert_eq!(shell::of(Path::new("/no/shell")).await, None);
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn the_registry_tells_the_path_of_a_new_terminal() {
        let path = registry::path().await;
        assert!(has(&path, OsStr::new("cmd.exe")), "{path:?}");

        let value = |name: &str| (name == "HOME").then(|| r"C:\Users\王 Ning".to_owned());
        for (text, expanded) in [
            (r"%HOME%\bin;C:\100%", r"C:\Users\王 Ning\bin;C:\100%"),
            (r"%OTHER%\bin;%HOME%", r"%OTHER%\bin;C:\Users\王 Ning"),
            ("", ""),
        ] {
            assert_eq!(registry::expanded(text, value), expanded);
        }
    }

    #[test]
    fn a_program_is_found_by_its_name_or_taken_by_its_path() {
        let folder = tempfile::tempdir().unwrap();
        fs::write(folder.path().join("dsh"), "").unwrap();
        let path = env::join_paths(["/nowhere".as_ref(), folder.path()]).unwrap();

        assert!(has(&path, OsStr::new("dsh")));
        assert!(!has(&path, OsStr::new("node")));
        assert!(has(&path, OsStr::new("/opt/dsh/bin/dsh")));
    }
}
