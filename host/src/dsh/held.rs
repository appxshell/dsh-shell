use std::path::PathBuf;

use reqwest::{Client, Url, header::HeaderValue};
use tokio::process::Command;

use super::{
    DshError,
    log::Log,
    note::Note,
    process::{self, DshProcess},
    running::Found,
};

/// A dsh that this host starts, starts again when it dies, and stops.
pub struct Held {
    program: Command,
    note: Option<Note>,
    log: Option<Log>,
    process: Option<Process>,
}

enum Process {
    Started(Box<DshProcess>),
    /// A host before this one started it, and was killed.
    TakenOver {
        pid: u32,
    },
}

impl Held {
    /// A dsh to start: the program, with any arguments and environment of its own.
    pub fn new(program: Command) -> Self {
        Self {
            program: process::serve_locally(program),
            note: None,
            log: None,
            process: None,
        }
    }

    /// Writes down there which dsh it has started, and takes over the one that is written down, if that still runs.
    pub fn with_note(mut self, note: Note) -> Self {
        self.note = Some(note);
        self
    }

    /// Puts what dsh reports into this file, and not where this program's own goes.
    pub fn with_log(mut self, file: PathBuf) -> Self {
        self.log = Some(Log::new(file));
        self
    }

    pub(super) fn log(&self) -> Option<Log> {
        self.log.clone()
    }

    /// Where dsh answers and what opens it. It is started first when it doesn't run.
    pub(super) async fn sign_in(&mut self, http: &Client) -> Result<(Url, HeaderValue), DshError> {
        if let Some(Process::Started(process)) = &mut self.process
            && process.is_running()
        {
            return sign_in(process, http).await;
        }
        if let Some(note) = &self.note {
            match note.dsh(http).await {
                Err(DshError::NotRunning) => {}
                found => {
                    let Found {
                        origin,
                        cookie,
                        pid,
                    } = found?;
                    self.process = Some(Process::TakenOver { pid });
                    return Ok((origin, cookie));
                }
            }
        }

        if let Some(log) = &self.log {
            self.program.stderr(log.open().await);
        }
        let process = DshProcess::start(&mut self.program).await?;
        if let Some(note) = &self.note {
            note.write(process.address().origin()).await;
        }
        let signed_in = sign_in(&process, http).await;
        self.process = Some(Process::Started(Box::new(process)));
        signed_in
    }

    pub(super) async fn stop(&mut self, http: &Client) {
        match self.process.take() {
            Some(Process::Started(process)) => process.stop().await,
            Some(Process::TakenOver { pid }) => {
                // By now it can have ended, and its process id be another program's.
                let note = self.note.as_ref().expect("it was taken over by it");
                if !matches!(note.dsh(http).await, Err(DshError::NotRunning)) {
                    process::stop(pid).await;
                }
            }
            None => {}
        }
        if let Some(note) = &self.note {
            note.remove().await;
        }
    }
}

async fn sign_in(process: &DshProcess, http: &Client) -> Result<(Url, HeaderValue), DshError> {
    let address = process.address();
    let cookie = address.sign_in(http).await?;
    Ok((address.origin().clone(), cookie))
}
