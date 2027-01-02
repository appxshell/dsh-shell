//! Where dsh and the Node.js it runs on are found when our own PATH doesn't have them. A program that was opened from the
//! Finder or a desktop's menu has the system's PATH, and not what the person's shell adds to it.

use std::{
    env,
    ffi::{OsStr, OsString},
    io::{self, IsTerminal},
    os::unix::ffi::OsStrExt,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use tokio::{process::Command, time::timeout};

/// A shell reads the person's own files when it starts, and those can do anything.
const SHELL_WITHIN: Duration = Duration::from_secs(10);
/// Where installers put programs without a word to the shell, the last in the person's own folder.
const USUAL: [&str; 3] = ["/opt/homebrew/bin", "/usr/local/bin", ".local/bin"];

/// The PATH to start `programs` with: ours, then the login shell's, then the usual folders. `None` when ours will do.
pub(super) async fn beyond_ours(programs: &[&OsStr]) -> Option<OsString> {
    let ours = env::var_os("PATH").unwrap_or_default();
    // A terminal has given us its PATH already, and a second shell on it would get in the way.
    if programs.iter().all(|program| has(&ours, program)) || io::stdin().is_terminal() {
        return None;
    }
    let shell = env::var_os("SHELL").map(PathBuf::from);
    let theirs = match shell {
        Some(shell) => of_shell(&shell).await.unwrap_or_default(),
        None => OsString::new(),
    };
    let home = env::home_dir().unwrap_or_default();
    let usual = USUAL.iter().map(|folder| home.join(folder));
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

/// The PATH that the person has in a terminal. Nothing else of what the shell says is kept.
async fn of_shell(shell: &Path) -> Option<OsString> {
    let asked = Command::new(shell)
        .args(["-ilc", "/usr/bin/env"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output();
    let said = timeout(SHELL_WITHIN, asked).await.ok()?.ok()?.stdout;
    // The person's files may print something first.
    let path = said
        .split(|&byte| byte == b'\n')
        .filter_map(|line| line.strip_prefix(b"PATH="))
        .next_back()?;
    Some(OsStr::from_bytes(path).into())
}

#[cfg(test)]
mod tests {
    use std::{fs, os::unix::fs::PermissionsExt};

    use super::*;

    #[tokio::test]
    async fn a_login_shell_tells_its_path_whatever_else_it_says() {
        let folder = tempfile::tempdir().unwrap();
        let shell = folder.path().join("shell");
        let script = "#!/bin/sh\n[ \"$1\" = -ilc ] || exit 1\necho Welcome\nPATH=/of/theirs:/bin exec /bin/sh -c \"$2\"\n";
        fs::write(&shell, script).unwrap();
        fs::set_permissions(&shell, fs::Permissions::from_mode(0o755)).unwrap();

        assert_eq!(of_shell(&shell).await.unwrap(), "/of/theirs:/bin");
        assert_eq!(of_shell(Path::new("/no/shell")).await, None);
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
