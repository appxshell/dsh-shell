//! A real dsh in a folder of its own, with our plugin in it, thinking with upstream's scripted model. The last two come
//! from `bun install`; dsh needs Node.js as well. Nothing here reads or writes the dsh of whoever runs the tests.

use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Command as StdCommand, Stdio},
    sync::LazyLock,
    time::Duration,
};

use dsh_host::{
    Host, HostConfig,
    dsh::{Dsh, DshError, DshEvent, DshRequest, DshSource, Held, Subscription},
    service::Status,
};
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

/// The only model key that the DeepSeek of these tests takes, where a test has one tried. `model.ts` has it too.
pub const GOOD_KEY: &str = "sk-made-up-and-good";

/// What a session that isn't a Space runs on. dsh's own default has the model write a program that calls the tools; here,
/// as in our presets, the model calls them itself.
const PRESET: &str = "lab";

pub struct Lab {
    folder: TempDir,
    model_url: String,
    _model: Child,
    without_key: bool,
}

fn modules() -> PathBuf {
    let modules = Path::new(env!("CARGO_MANIFEST_DIR")).join("../node_modules/@deepseek-ai");
    assert!(modules.join("dsh").exists(), "run `bun install` first");
    modules
}

/// Our plugin, built from what is in `plugin/` now.
static PLUGIN: LazyLock<PathBuf> = LazyLock::new(|| {
    let plugin = fs::canonicalize(Path::new(env!("CARGO_MANIFEST_DIR")).join("../plugin")).unwrap();
    let build = StdCommand::new("bun")
        .args(["run", "build"])
        .current_dir(&plugin)
        .output();
    assert!(build.unwrap().status.success(), "the plugin doesn't build");
    plugin.join("lib/index.js")
});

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
        let mut model = Command::new("bun");
        model
            .arg(modules().join("dsh-llm-mock-server/src/bin.ts"))
            .args(["--port", "0", "--repeat-last"])
            .args(script);
        Self::with(model).await
    }

    /// The same where every agent has a script of its own. `model.ts` says what is in one.
    pub async fn with_scripts(scripts: &Value) -> Self {
        let mut model = Command::new("bun");
        model
            .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("model.ts"))
            .arg(scripts.to_string());
        Self::with(model).await
    }

    /// Gives every agent upstream's tools for files. dsh web leaves them to presets, and none of ours has them yet.
    pub fn with_file_tools(self) -> Self {
        self.patch(&[json!({ "id": "tool-fs", "disabled": false })]);
        self
    }

    /// Gives every agent upstream's tool for commands.
    pub fn with_shell(self) -> Self {
        self.patch(&[json!({ "id": "tool-bash", "disabled": false })]);
        self
    }

    /// Takes our plugin out of dsh.
    pub fn without_plugin(self) -> Self {
        fs::write(self.outside("test.yml"), "[]").unwrap();
        self
    }

    /// Takes the model key away.
    pub fn without_key(mut self) -> Self {
        self.without_key = true;
        self
    }

    /// Writes down what this lab's dsh has beside upstream's web profile.
    fn patch(&self, more: &[Value]) {
        // dsh asks the model for a title beside the first answer, which would take a turn of the script.
        let mut patch = vec![
            json!({ "id": "session-title-llm", "disabled": true }),
            json!({ "insert": [{ "id": "dsh-shell", "name": *PLUGIN }] }),
            json!({ "insert": [{ "id": "preset-lab", "name": "@deepseek-ai/dsh-agent-preset", "config": {
                "id": PRESET,
                "plugins": [
                    { "id": "tools", "name": "@deepseek-ai/dsh-tool-registry-native" },
                    { "id": "bash", "name": "@deepseek-ai/dsh-tool-bash" },
                    { "id": "ask", "name": "@deepseek-ai/dsh-tool-ask-user" },
                ],
            } }] }),
        ];
        patch.extend_from_slice(more);
        fs::write(self.outside("test.yml"), Value::from(patch).to_string()).unwrap();
    }

    async fn with(mut model: Command) -> Self {
        let folder = tempfile::tempdir().unwrap();
        fs::create_dir(folder.path().join("work")).unwrap();

        let mut model = model
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let mut lines = BufReader::new(model.stdout.take().unwrap()).lines();
        let ready = timeout(PATIENCE, lines.next_line()).await.unwrap().unwrap();
        let ready: Value = serde_json::from_str(&ready.expect("the model didn't start")).unwrap();
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });

        let lab = Self {
            folder,
            model_url: ready["baseURL"].as_str().unwrap().into(),
            _model: model,
            without_key: false,
        };
        lab.patch(&[]);
        lab
    }

    /// The folder the sessions work in. Its parent is outside what dsh lets a tool write to without asking.
    pub fn work(&self) -> PathBuf {
        self.folder.path().join("work")
    }

    pub fn outside(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    /// The folder of this lab's dsh.
    pub fn dsh_folder(&self) -> PathBuf {
        self.folder.path().join("dsh")
    }

    /// The command that starts this lab's dsh.
    pub fn dsh(&self) -> StdCommand {
        let mut dsh = StdCommand::new(node());
        dsh.arg(modules().join("dsh/lib/bin.js"))
            .arg("--patch")
            .arg(self.folder.path().join("test.yml"))
            .current_dir(self.folder.path())
            .env("DSH_HOME", self.dsh_folder())
            .env("HOME", self.folder.path())
            .env("DEEPSEEK_BASE_URL", &self.model_url)
            .env("DEEPSEEK_API_KEY", "a-key-the-model-does-not-check");
        if self.without_key {
            dsh.env_remove("DEEPSEEK_API_KEY");
        }
        dsh
    }

    /// The same as one program, for what takes no arguments. It writes its process id down.
    #[cfg(unix)]
    pub fn dsh_program(&self) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;

        let dsh = self.dsh();
        let quoted = |text: &std::ffi::OsStr| format!("'{}'", text.to_str().unwrap());
        // dsh is asked for its version too, and that isn't the one that runs.
        let pid = self.outside("pid").display().to_string();
        let mut script = format!("#!/bin/sh\n[ \"$1\" = --profile ] && echo $$ > '{pid}'\n");
        for (name, value) in dsh.get_envs() {
            let name = name.to_str().unwrap();
            script += &match value {
                Some(value) => format!("export {name}={}\n", quoted(value)),
                None => format!("unset {name}\n"),
            };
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

    /// A folder for programs, and nothing in it until something is [`install`](Self::install)ed.
    #[cfg(unix)]
    pub fn programs(&self) -> PathBuf {
        let programs = self.outside("programs");
        fs::create_dir_all(&programs).unwrap();
        programs
    }

    /// Puts a program there that runs this, with the arguments it is given after it.
    #[cfg(unix)]
    pub fn install(&self, name: &str, runs: &str) {
        use std::os::unix::fs::PermissionsExt;

        // It is looked for all the while, and must not be found half written.
        let written = self.outside("written");
        fs::write(&written, format!("#!/bin/sh\n{runs}\n")).unwrap();
        fs::set_permissions(&written, fs::Permissions::from_mode(0o755)).unwrap();
        fs::rename(written, self.programs().join(name)).unwrap();
    }

    #[cfg(unix)]
    pub fn install_node(&self) {
        self.install("node", &format!("exec '{}' \"$@\"", node().display()));
    }

    /// The little of pnpm that dsh needs for a plugin that is on this computer. `pnpm.ts` says what that is.
    #[cfg(unix)]
    pub fn install_pnpm(&self) {
        let pnpm = Path::new(env!("CARGO_MANIFEST_DIR")).join("pnpm.ts");
        self.install("pnpm", &format!("exec node '{}' \"$@\"", pnpm.display()));
    }

    /// dsh as npm installs it: upstream's, without anything of this lab's but the model that it asks.
    #[cfg(unix)]
    pub fn install_dsh(&self) {
        let dsh = modules().join("dsh/lib/bin.js");
        self.install(
            "dsh",
            &format!(
                "export HOME='{}' DEEPSEEK_BASE_URL='{}'\nunset DEEPSEEK_API_KEY\nexec node '{}' \"$@\"",
                self.folder.path().display(),
                self.model_url,
                dsh.display()
            ),
        );
    }

    #[cfg(unix)]
    pub fn pid(&self) -> String {
        fs::read_to_string(self.outside("pid"))
            .unwrap()
            .trim()
            .into()
    }

    /// What a host on this lab's dsh starts with. It keeps its state beside dsh's.
    #[cfg(unix)]
    pub fn host_config(&self) -> HostConfig {
        self.install_node();
        let path = format!("{}:/usr/bin:/bin", self.programs().display());
        HostConfig {
            dsh: self.dsh_program().into(),
            path: Some(path.into()),
            deepseek: self.model_url.clone(),
            dsh_folder: self.dsh_folder(),
            dsh_log: Some(self.outside("state/dsh.log")),
            name: "Home computer".into(),
            relays: Vec::new(),
            state_folder: self.outside("state"),
        }
    }

    /// A host on this lab's dsh, which it starts when none is running.
    #[cfg(unix)]
    pub async fn host(&self) -> Host {
        Host::start(self.host_config()).await.unwrap()
    }

    /// Starts dsh as a person would, and waits until it is up.
    pub async fn start(&self) -> Child {
        self.start_with(self.dsh()).await
    }

    /// The same with the one that was [`install`](Self::install_dsh)ed.
    #[cfg(unix)]
    pub async fn start_installed(&self) -> Child {
        let mut dsh = StdCommand::new(self.programs().join("dsh"));
        dsh.env("PATH", self.programs())
            .env("DSH_HOME", self.dsh_folder());
        self.start_with(dsh).await
    }

    async fn start_with(&self, dsh: StdCommand) -> Child {
        let mut command: Command = dsh.into();
        let mut dsh = command
            .args(["--profile", "web", "--no-open", "--port", "0"])
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let mut lines = BufReader::new(dsh.stdout.take().unwrap()).lines();
        let ready = timeout(PATIENCE, lines.next_line()).await.unwrap().unwrap();
        assert!(ready.unwrap().starts_with("dsh web: "));
        tokio::spawn(async move { while let Ok(Some(_)) = lines.next_line().await {} });
        dsh
    }

    /// Connects to the dsh that runs. It prints its address a moment before our plugin tells of it.
    pub async fn connect(&self) -> (Dsh, Events) {
        let connected = async {
            loop {
                match open(DshSource::Connect(self.dsh_folder())).await {
                    Err(DshError::NotRunning) => {
                        tokio::time::sleep(Duration::from_millis(20)).await
                    }
                    opened => return opened.unwrap(),
                }
            }
        };
        timeout(PATIENCE, connected)
            .await
            .expect("the plugin never told of dsh")
    }

    pub async fn hold(&self) -> (Dsh, Events) {
        open(Held::new(self.dsh().into()).into()).await.unwrap()
    }

    /// A Space that this Bot leads, in the same workspace of dsh as the others.
    pub async fn space_of(&self, dsh: &Dsh, bot: &str) -> Session {
        let preset = format!("dsh-shell-bot-{bot}");
        self.create(dsh, json!({ "cwd": self.work(), "agentPreset": preset }))
            .await
    }

    /// Creates a session in the lab's folder and follows it from the start.
    pub async fn session(&self, dsh: &Dsh) -> Session {
        self.create(dsh, json!({ "cwd": self.work(), "agentPreset": PRESET }))
            .await
    }

    /// Follows the default Space, which our plugin makes and our SuperAgent runs.
    pub async fn default_space(&self, dsh: &Dsh) -> Session {
        let made = async {
            loop {
                if let [id] = default_sessions(dsh).await.as_slice() {
                    return Session::follow(dsh, id).await;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        timeout(PATIENCE, made)
            .await
            .expect("the default Space was never made")
    }

    /// The same for a Space that a Bot leads. It has a workspace of dsh for itself, whose folders it works in: the lab's, then `extra`.
    pub async fn space(&self, dsh: &Dsh, extra: &[PathBuf]) -> Session {
        let request = json!({ "request": { "path": self.work() } });
        let created = dsh.call("workspace/create", request).await.unwrap();
        let workspace = &created["workspace"];
        let folders: Vec<_> = [self.work()]
            .iter()
            .chain(extra)
            .map(|path| json!({ "kind": "dir", "path": path }))
            .collect();
        let request = json!({ "request": {
            "environmentId": workspace["defaultEnvironmentId"], "resources": folders,
        } });
        dsh.call("workspace/updateEnvironment", request)
            .await
            .unwrap();

        let id = &workspace["workspaceId"];
        self.create(
            dsh,
            json!({ "workspaceId": id, "agentPreset": "dsh-shell-bot-general" }),
        )
        .await
    }

    async fn create(&self, dsh: &Dsh, request: Value) -> Session {
        let request = json!({ "request": request });
        let created = dsh.call("session/create", request).await.unwrap();
        Session::follow(dsh, created["sessionId"].as_str().unwrap()).await
    }
}

/// The sessions that the SuperAgent runs.
pub async fn default_sessions(dsh: &Dsh) -> Vec<String> {
    let listed = dsh
        .call("session/list", json!({ "_request": {} }))
        .await
        .unwrap();
    listed["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["projections"]["values"]["agentPreset"] == "dsh-shell-superagent")
        .map(|item| item["sessionId"].as_str().unwrap().into())
        .collect()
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
        Self::follow_at(dsh, id, json!({ "kind": "session", "sessionId": id })).await
    }

    /// The session of a Bot that got its work from the session `parent`.
    pub async fn follow_bot(dsh: &Dsh, parent: &str, id: &str) -> Self {
        let address = json!({
            "kind": "subagent", "parentSessionId": parent, "childSessionId": id, "mode": "continuable",
        });
        Self::follow_at(dsh, id, address).await
    }

    async fn follow_at(dsh: &Dsh, id: &str, address: Value) -> Self {
        let request = json!({ "request": { "address": address } });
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
        assert_eq!(accepted["accepted"], true);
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

/// The files in which our plugin tells where dsh runs, in dsh's folder.
pub fn told(dsh_folder: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dsh_folder.join("state/dsh-shell/running")) else {
        return Vec::new();
    };
    entries.map(|entry| entry.unwrap().path()).collect()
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

/// Waits until a host is in this state.
pub async fn stands(host: &Host, expected: impl Fn(&Status) -> bool) {
    let mut changes = host.changes();
    let settled = async {
        while !expected(&host.status()) {
            assert!(changes.next().await, "the host is gone");
        }
    };
    let waited = timeout(PATIENCE, settled).await;
    assert!(waited.is_ok(), "it stays at {:?}", host.status());
}
