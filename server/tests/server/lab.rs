//! A real dsh in a folder of its own, thinking with upstream's scripted model. Both come from `bun install`; dsh needs
//! Node.js 24 as well. Nothing here reads or writes the dsh of whoever runs the tests.

use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Command as StdCommand, Stdio},
    time::Duration,
};

use dsh_shell_server::dsh::{Dsh, DshError, DshEvent, DshRequest, DshSource, Subscription};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::{Child, Command},
    sync::mpsc,
    time::timeout,
};

/// Longer than anything here takes, so that a wait that never ends fails its test.
pub const PATIENCE: Duration = Duration::from_secs(60);

pub struct Lab {
    folder: TempDir,
    model_url: String,
    _model: Child,
}

fn modules() -> PathBuf {
    let modules = Path::new(env!("CARGO_MANIFEST_DIR")).join("../node_modules/@deepseek-ai");
    assert!(modules.join("dsh").exists(), "run `bun install` first");
    modules
}

/// Node.js itself. `bun run` puts a `node` first in PATH that is Bun, and dsh doesn't run on Bun.
fn node() -> PathBuf {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    env::split_paths(&env::var_os("PATH").unwrap())
        .filter_map(|folder| fs::canonicalize(folder.join(name)).ok())
        .find(|program| {
            !program
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("bun")
        })
        .expect("dsh needs Node.js, and there is none in PATH")
}

impl Lab {
    /// `script` is the model's: what it answers, one entry per request, the last one for all that follow.
    pub async fn new(script: &[&str]) -> Self {
        let folder = tempfile::tempdir().unwrap();
        fs::create_dir(folder.path().join("work")).unwrap();
        // dsh asks the model for a title beside the first answer, which would take a turn of the script.
        fs::write(
            folder.path().join("test.yml"),
            "- id: session-title-llm\n  disabled: true\n",
        )
        .unwrap();

        let mut model = Command::new("bun")
            .arg(modules().join("dsh-llm-mock-server/src/bin.ts"))
            .args(["--port", "0", "--repeat-last"])
            .args(script)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let mut lines = BufReader::new(model.stdout.take().unwrap()).lines();
        let ready = timeout(PATIENCE, lines.next_line()).await.unwrap().unwrap();
        let ready: Value = serde_json::from_str(&ready.expect("the model didn't start")).unwrap();
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });

        Self {
            folder,
            model_url: ready["baseURL"].as_str().unwrap().into(),
            _model: model,
        }
    }

    /// The folder the sessions work in. Its parent is outside what dsh lets a tool write to without asking.
    pub fn work(&self) -> PathBuf {
        self.folder.path().join("work")
    }

    pub fn outside(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    /// The command that starts this lab's dsh.
    pub fn dsh(&self) -> StdCommand {
        let mut dsh = StdCommand::new(node());
        dsh.arg(modules().join("dsh/lib/bin.js"))
            .arg("--patch")
            .arg(self.folder.path().join("test.yml"))
            .current_dir(self.folder.path())
            .env("DSH_HOME", self.folder.path().join("dsh"))
            .env("HOME", self.folder.path())
            .env("DEEPSEEK_BASE_URL", &self.model_url)
            .env("DEEPSEEK_API_KEY", "a-key-the-model-does-not-check");
        dsh
    }

    /// The same as one program, for what takes no arguments. It writes its process id down.
    #[cfg(unix)]
    pub fn dsh_program(&self) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;

        let dsh = self.dsh();
        let quoted = |text: &std::ffi::OsStr| format!("'{}'", text.to_str().unwrap());
        let mut script = format!("#!/bin/sh\necho $$ > '{}'\n", self.outside("pid").display());
        for (name, value) in dsh.get_envs() {
            script += &format!(
                "export {}={}\n",
                name.to_str().unwrap(),
                quoted(value.unwrap())
            );
        }
        script += &format!("exec {}", quoted(dsh.get_program()));
        for argument in dsh.get_args() {
            script += &format!(" {}", quoted(argument));
        }
        script += " \"$@\"\n";

        let program = self.outside("dsh-program");
        fs::write(&program, script).unwrap();
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        program
    }

    #[cfg(unix)]
    pub fn pid(&self) -> String {
        fs::read_to_string(self.outside("pid"))
            .unwrap()
            .trim()
            .into()
    }

    pub async fn hold(&self) -> (Dsh, Events) {
        open(DshSource::Hold(self.dsh().into())).await.unwrap()
    }

    /// Creates a session in the lab's folder and follows it from the start.
    pub async fn session(&self, dsh: &Dsh) -> Session {
        let request = json!({ "request": { "cwd": self.work() } });
        let created = dsh.call("session/create", request).await.unwrap();
        Session::follow(dsh, created["sessionId"].as_str().unwrap()).await
    }
}

pub async fn open(source: DshSource) -> Result<(Dsh, Events), DshError> {
    let (dsh, events) = timeout(PATIENCE, Dsh::open(source)).await.unwrap()?;
    Ok((dsh, Events(events)))
}

pub struct Events(pub mpsc::Receiver<DshEvent>);

impl Events {
    /// The first event that `wanted` recognises. What comes before it is skipped.
    pub async fn until<T>(&mut self, mut wanted: impl FnMut(DshEvent) -> Option<T>) -> T {
        let found = async {
            loop {
                if let Some(found) = wanted(self.0.recv().await.expect("the events ended")) {
                    return found;
                }
            }
        };
        timeout(PATIENCE, found)
            .await
            .expect("the event never came")
    }

    pub async fn asked(&mut self) -> DshRequest {
        self.until(|event| match event {
            DshEvent::Asked(request) => Some(request),
            _ => None,
        })
        .await
    }
}

/// A session as a client sees it: what is in it already, and what is added while following.
pub struct Session {
    pub id: String,
    pub history: Vec<Value>,
    stream: Subscription,
}

impl Session {
    pub async fn follow(dsh: &Dsh, id: &str) -> Self {
        let request = json!({ "request": { "address": { "kind": "session", "sessionId": id } } });
        let mut stream = dsh.subscribe("session/follow", request).unwrap();
        let mut snapshot = timeout(PATIENCE, stream.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        assert_eq!(snapshot["type"], "snapshot");
        let Value::Array(records) = snapshot["records"].take() else {
            panic!("a snapshot without records");
        };
        Self {
            id: id.into(),
            history: records
                .into_iter()
                .map(|mut record| record["event"].take())
                .collect(),
            stream,
        }
    }

    pub async fn say(&self, dsh: &Dsh, text: &str) {
        let request = json!({ "request": {
            "requestId": text, "sessionId": self.id, "mode": "queue",
            "content": [{ "type": "text", "text": text }],
        } });
        let accepted = dsh.call("session/prompt", request).await.unwrap();
        assert_eq!(accepted, json!({ "accepted": true }));
    }

    pub async fn next(&mut self) -> Option<Result<Value, DshError>> {
        self.stream.next().await
    }

    /// Reads on until the agent has finished its turn, and returns the events in between.
    pub async fn turn(&mut self) -> Vec<Value> {
        let read = async {
            let mut events = Vec::new();
            loop {
                let mut item = self
                    .stream
                    .next()
                    .await
                    .expect("the session's stream ended")
                    .unwrap();
                let event = item["event"].take();
                let ended = event["type"] == "turn/end";
                events.push(event);
                if ended {
                    return events;
                }
            }
        };
        timeout(PATIENCE, read).await.expect("the turn never ended")
    }
}

/// The text of every message of one kind, `assistant/message` or `tool/result`.
pub fn texts(events: &[Value], kind: &str) -> Vec<String> {
    events
        .iter()
        .filter(|event| event["type"] == kind)
        .flat_map(|event| event["data"]["message"]["content"].as_array().unwrap())
        .filter_map(|block| Some(block["text"].as_str()?.to_owned()))
        .collect()
}

/// Waits until a file is there.
pub async fn exists(path: &Path) {
    let settled = async {
        while !path.exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    timeout(PATIENCE, settled)
        .await
        .expect("the file never appeared");
}

#[cfg(unix)]
pub fn kill(pid: &str, signal: &str) {
    let status = StdCommand::new("kill")
        .args(["-s", signal, pid])
        .status()
        .unwrap();
    assert!(status.success());
}

#[cfg(unix)]
pub fn runs(pid: &str) -> bool {
    let kill = StdCommand::new("kill").args(["-0", pid]).output().unwrap();
    kill.status.success()
}
