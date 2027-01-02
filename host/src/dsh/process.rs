use std::{process::Stdio, time::Duration};

#[cfg(unix)]
use rustix::process::{Pid, Signal, kill_process, test_kill_process};
#[cfg(unix)]
use tokio::time::sleep;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::{Child, Command},
    time::timeout,
};

use super::{DshError, address::DshAddress};

/// The first start of a dsh also writes its profile, and takes longest.
const READY_WITHIN: Duration = Duration::from_secs(60);
/// How long dsh may take to save its work when asked to stop.
const STOP_WITHIN: Duration = Duration::from_secs(10);
/// How often to look whether one that isn't our child has ended, which the system doesn't tell.
#[cfg(unix)]
const LOOK_EVERY: Duration = Duration::from_millis(50);

/// A dsh web that this host started, and stops.
pub(super) struct DshProcess {
    child: Child,
    address: DshAddress,
}

/// Adds what makes a dsh command serve only this computer, on a free port, without opening a browser.
pub(super) fn serve_locally(mut dsh: Command) -> Command {
    dsh.args([
        "--profile",
        "web",
        "--no-open",
        "--host",
        "127.0.0.1",
        "--port",
        "0",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .kill_on_drop(true);
    // Ctrl-C in a terminal reaches the whole process group. In a group of its own, dsh stops when this host says so.
    #[cfg(unix)]
    dsh.process_group(0);
    dsh
}

impl DshProcess {
    /// Starts dsh and waits until it prints its address, which it does once it is ready.
    pub(super) async fn start(dsh: &mut Command) -> Result<Self, DshError> {
        let mut child = dsh.spawn().map_err(DshError::NotStarted)?;
        let stdout = child.stdout.take().expect("stdout is piped");
        let mut lines = BufReader::new(stdout).lines();

        let ready = async {
            while let Ok(Some(line)) = lines.next_line().await {
                // `dsh web: http://127.0.0.1:<port>/?token=<token>`
                if let Some(address) = line.split_whitespace().find_map(|word| word.parse().ok()) {
                    return Ok(address);
                }
            }
            Err(child
                .wait()
                .await
                .map_or_else(DshError::NotStarted, DshError::Exited))
        };
        let address = timeout(READY_WITHIN, ready)
            .await
            .unwrap_or(Err(DshError::StartTimedOut(READY_WITHIN)))?;

        // Keep reading, or dsh would block once the pipe is full. Nothing is passed on: a line can hold the launch
        // token. What dsh reports goes to stderr.
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
        Ok(Self { child, address })
    }

    pub(super) fn address(&self) -> &DshAddress {
        &self.address
    }

    pub(super) fn is_running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Asks dsh to stop and waits for it; ends it when it takes too long.
    pub(super) async fn stop(mut self) {
        #[cfg(unix)]
        if let Some(pid) = self.child.id().and_then(pid) {
            let asked = kill_process(pid, Signal::TERM);
            if asked.is_ok() && timeout(STOP_WITHIN, self.child.wait()).await.is_ok() {
                return;
            }
        }
        // It may have ended by itself; either way there is nothing left to stop.
        let _ = self.child.kill().await;
    }
}

/// The same for a dsh that isn't this host's child.
#[cfg(unix)]
pub(super) async fn stop(id: u32) {
    let Some(pid) = pid(id) else {
        return;
    };
    let gone = async {
        while test_kill_process(pid).is_ok() {
            sleep(LOOK_EVERY).await;
        }
    };
    if kill_process(pid, Signal::TERM).is_ok() && timeout(STOP_WITHIN, gone).await.is_err() {
        // It may have ended in this moment.
        let _ = kill_process(pid, Signal::KILL);
    }
}

/// The same for a dsh that isn't this host's child. Windows has no way to ask it.
#[cfg(not(unix))]
pub(super) async fn stop(id: u32) {
    // It may have ended by itself; either way there is nothing left to stop.
    let _ = Command::new("taskkill")
        .args(["/F", "/PID", &id.to_string()])
        .stdin(Stdio::null())
        .output()
        .await;
}

#[cfg(unix)]
fn pid(id: u32) -> Option<Pid> {
    Pid::from_raw(i32::try_from(id).ok()?)
}
