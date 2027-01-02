//! What dsh reports, kept in a file. dsh writes to the file itself and not through the host, so that it can go on when the
//! host is killed.

use std::{
    io,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use tokio::{
    fs::{self, OpenOptions},
    time::sleep,
};

/// Enough for what led to a failure. There are two of this size at most: the file, and what was in it before.
const LIMIT: u64 = 1024 * 1024;
const LOOK_EVERY: Duration = Duration::from_secs(10);

#[derive(Debug, Clone)]
pub(super) struct Log {
    file: PathBuf,
}

impl Log {
    pub(super) fn new(file: PathBuf) -> Self {
        Self { file }
    }

    /// Where a dsh that is started now writes.
    pub(super) async fn open(&self) -> Stdio {
        // Also when dsh never gets far enough for `keep_small`.
        let _ = self.shorten(LIMIT).await;
        match append(&self.file).await {
            Ok(file) => file.into(),
            // dsh is worth more than its log.
            Err(_) => Stdio::inherit(),
        }
    }

    /// Looks after the size for as long as it is awaited.
    pub(super) async fn keep_small(&self) {
        loop {
            sleep(LOOK_EVERY).await;
            // The next time will do.
            let _ = self.shorten(LIMIT).await;
        }
    }

    /// Starts the file over once it is longer than this, and keeps what was in it as `<name>.old`.
    async fn shorten(&self, limit: u64) -> io::Result<()> {
        if fs::metadata(&self.file).await?.len() <= limit {
            return Ok(());
        }
        let mut old = self.file.clone().into_os_string();
        old.push(".old");
        let kept = fs::copy(&self.file, old).await;
        // In place, since dsh has it open and goes on at its end. What it writes in this moment is lost.
        let file = OpenOptions::new().write(true).open(&self.file).await?;
        file.set_len(0).await?;
        kept.map(drop)
    }
}

/// Only this user may read it: dsh can quote what the person said.
async fn append(path: &Path) -> io::Result<std::fs::File> {
    let mut options = OpenOptions::new();
    options.append(true).create(true);
    #[cfg(unix)]
    options.mode(0o600);
    Ok(options.open(path).await?.into_std().await)
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    #[tokio::test]
    async fn it_starts_over_when_it_is_long_and_keeps_what_was_before() {
        let folder = tempfile::tempdir().unwrap();
        let log = Log::new(folder.path().join("dsh.log"));
        let read = |name| std::fs::read_to_string(folder.path().join(name)).unwrap_or_default();
        let mut dsh = append(&log.file).await.unwrap();

        dsh.write_all(b"first\n").unwrap();
        log.shorten(6).await.unwrap();
        assert_eq!(read("dsh.log"), "first\n");

        dsh.write_all(b"second\n").unwrap();
        log.shorten(6).await.unwrap();
        assert_eq!(read("dsh.log"), "");
        assert_eq!(read("dsh.log.old"), "first\nsecond\n");

        // dsh, which has had it open all the while, goes on at its new end.
        dsh.write_all(b"third\n").unwrap();
        assert_eq!(read("dsh.log"), "third\n");
        dsh.write_all(b"fourth\n").unwrap();
        log.shorten(6).await.unwrap();
        assert_eq!(read("dsh.log.old"), "third\nfourth\n");
    }
}
