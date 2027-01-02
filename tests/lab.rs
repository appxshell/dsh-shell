//! A real dsh in a folder of its own, with our plugin in it, thinking with upstream's scripted model. The last two come
//! from `bun install`; dsh needs Node.js as well. Nothing here reads or writes the dsh of whoever runs the tests.

use std::{
    env,
    ffi::{OsStr, OsString},
    fs, io,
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

/// What the system calls the person's own folder.
const HOME: &str = if cfg!(windows) { "USERPROFILE" } else { "HOME" };

pub struct Lab {
    /// Where everything of it is, below a temporary folder. People's folders have such names.
    folder: PathBuf,
    _temporary: TempDir,
    model_url: String,
    _model: Child,
    without_key: bool,
}

/// Not with `..` in it, which dsh takes for another path, nor canonicalized, which gives one on Windows that few programs take.
fn repository() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap()
}

fn modules() -> PathBuf {
    let modules = repository().join("node_modules/@deepseek-ai");
    assert!(modules.join("dsh").exists(), "run `bun install` first");
    modules
}

/// Our plugin, built from what is in `plugin/` now, as what dsh imports.
static PLUGIN: LazyLock<String> = LazyLock::new(|| {
    let plugin = repository().join("plugin");
    let build = StdCommand::new("bun")
        .args(["run", "build"])
        .current_dir(&plugin)
        .output();
    assert!(build.unwrap().status.success(), "the plugin doesn't build");
    let file = plugin.join("lib/index.js").display().to_string();
    if cfg!(windows) {
        format!("file:///{}", file.replace('\\', "/"))
    } else {
        file
    }
});

const NODE: &str = if cfg!(windows) { "node.exe" } else { "node" };

/// Node.js itself. `bun run` puts a `node` first in PATH that is Bun, and dsh doesn't run on Bun.
fn node() -> PathBuf {
    env::split_paths(&env::var_os("PATH").unwrap())
        .filter_map(|folder| fs::canonicalize(folder.join(NODE)).ok())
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
        let temporary = tempfile::tempdir().unwrap();
        let folder = temporary.path().join("实 验");
        fs::create_dir_all(folder.join("work")).unwrap();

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
            _temporary: temporary,
            model_url: ready["baseURL"].as_str().unwrap().into(),
            _model: model,
            without_key: false,
        };
        lab.patch(&[]);
        lab
    }

    /// The folder the sessions work in. Its parent is outside what dsh lets a tool write to without asking.
    pub fn work(&self) -> PathBuf {
        self.folder.join("work")
    }

    pub fn outside(&self, name: &str) -> PathBuf {
        self.folder.join(name)
    }

    /// The folder of this lab's dsh.
    pub fn dsh_folder(&self) -> PathBuf {
        self.folder.join("dsh")
    }

    /// The command that starts this lab's dsh.
    pub fn dsh(&self) -> StdCommand {
        let mut dsh = StdCommand::new(node());
        dsh.arg(modules().join("dsh/lib/bin.js"))
            .arg("--patch")
            .arg(self.folder.join("test.yml"))
            .current_dir(&self.folder)
            .env("DSH_HOME", self.dsh_folder())
            .env(HOME, &self.folder)
            .env("DEEPSEEK_BASE_URL", &self.model_url)
            .env("DEEPSEEK_API_KEY", "a-key-the-model-does-not-check");
        if self.without_key {
            dsh.env_remove("DEEPSEEK_API_KEY");
        }
        dsh
    }

    /// The same as one program, for what takes no arguments.
    pub fn dsh_program(&self) -> PathBuf {
        let dsh = self.dsh();
        let arguments: Vec<_> = dsh.get_args().collect();
        self.write_program("dsh-program", dsh.get_envs(), dsh.get_program(), &arguments)
    }

    /// A folder for programs, and nothing in it until something is installed.
    pub fn programs(&self) -> PathBuf {
        let programs = self.outside("programs");
        fs::create_dir_all(&programs).unwrap();
        programs
    }

    /// A PATH with that folder, and with what belongs to the system and has no program of ours.
    pub fn path(&self) -> OsString {
        let system = cfg!(windows).then(|| {
            let system: PathBuf = env::var_os("SystemRoot").unwrap().into();
            system.join("System32")
        });
        env::join_paths([self.programs()].into_iter().chain(system)).unwrap()
    }

    /// Puts a program there that is a file for Node.js, which is looked for in PATH.
    fn install<'a>(
        &self,
        name: &str,
        environment: impl IntoIterator<Item = (&'a OsStr, Option<&'a OsStr>)>,
        file: &Path,
    ) {
        // It is looked for all the while, and must not be found half written.
        let written = self.write_program("written", environment, "node".as_ref(), &[file.as_ref()]);
        fs::rename(written, self.programs().join(named(name))).unwrap();
    }

    /// The same for a few lines of JavaScript.
    pub fn install_script(&self, name: &str, script: &str) {
        let file = self.outside(&format!("{name}.mjs"));
        fs::write(&file, script).unwrap();
        self.install(name, [], &file);
    }

    pub fn install_node(&self) {
        let there = self.programs().join(NODE);
        if cfg!(windows) {
            // Nothing but the program itself is found by this name. The one that is there may be running.
            if !there.exists() {
                let written = self.outside("written.exe");
                fs::hard_link(node(), &written)
                    .or_else(|_| fs::copy(node(), &written).map(drop))
                    .unwrap();
                fs::rename(written, there).unwrap();
            }
        } else {
            let written = self.write_program("written", [], node().as_ref(), &[]);
            fs::rename(written, there).unwrap();
        }
    }

    pub fn remove_node(&self) {
        fs::remove_file(self.programs().join(NODE)).unwrap();
    }

    /// The little of pnpm that dsh needs for a plugin that is on this computer. `pnpm.ts` says what that is.
    pub fn install_pnpm(&self) {
        self.install("pnpm", [], &repository().join("tests/pnpm.ts"));
    }

    /// dsh as npm installs it: upstream's, without anything of this lab's but the model that it asks.
    pub fn install_dsh(&self) {
        let environment: [(&OsStr, Option<&OsStr>); 3] = [
            (HOME.as_ref(), Some(self.folder.as_ref())),
            ("DEEPSEEK_BASE_URL".as_ref(), Some(self.model_url.as_ref())),
            ("DEEPSEEK_API_KEY".as_ref(), None),
        ];
        self.install("dsh", environment, &modules().join("dsh/lib/bin.js"));
    }

    /// Writes a program that runs another one in this environment, with these arguments and then its own.
    fn write_program<'a>(
        &self,
        name: &str,
        environment: impl IntoIterator<Item = (&'a OsStr, Option<&'a OsStr>)>,
        program: &OsStr,
        arguments: &[&OsStr],
    ) -> PathBuf {
        let words = [program].into_iter().chain(arguments.iter().copied());
        let words = words.map(|word| word.to_str().unwrap());
        let environment = environment
            .into_iter()
            .map(|(name, value)| (name.to_str().unwrap(), value.map(|it| it.to_str().unwrap())));
        let file = self.outside(&named(name));
        fs::write(&file, script(environment, words)).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
        file
    }

    /// The process id of this lab's dsh, once it runs and our plugin tells of it.
    pub async fn pid(&self) -> String {
        let found = async {
            loop {
                let told = told(&self.dsh_folder());
                let pids = told
                    .iter()
                    .filter_map(|file| file.file_name()?.to_str()?.strip_suffix(".json"));
                if let Some(pid) = pids.into_iter().find(|pid| runs(pid)) {
                    return pid.to_owned();
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        timeout(PATIENCE, found).await.expect("no dsh runs")
    }

    /// What a host on this lab's dsh starts with. It keeps its state beside dsh's.
    pub fn host_config(&self) -> HostConfig {
        self.install_node();
        let ours = self.path();
        let system: &[&str] = if cfg!(windows) {
            &[]
        } else {
            &["/usr/bin", "/bin"]
        };
        let path = env::split_paths(&ours).chain(system.iter().map(PathBuf::from));
        HostConfig {
            dsh: self.dsh_program().into(),
            path: Some(env::join_paths(path).unwrap()),
            deepseek: self.model_url.clone(),
            dsh_folder: self.dsh_folder(),
            dsh_log: Some(self.outside("state/dsh.log")),
            name: "Home computer".into(),
            relays: Vec::new(),
            state_folder: self.outside("state"),
        }
    }

    /// A host on this lab's dsh, which it starts when none is running.
    pub async fn host(&self) -> Host {
        Host::start(self.host_config()).await.unwrap()
    }

    /// Starts dsh as a person would, and waits until it is up.
    pub async fn start(&self) -> Child {
        self.start_with(self.dsh()).await
    }

    /// The same with the one that was [`install`](Self::install_dsh)ed.
    pub async fn start_installed(&self) -> Child {
        let mut dsh = StdCommand::new(self.programs().join(named("dsh")));
        dsh.env("PATH", self.path())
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

/// What a program is found by: on Windows npm installs its commands as `.cmd` files.
pub fn named(program: &str) -> String {
    format!("{program}{}", if cfg!(windows) { ".cmd" } else { "" })
}

/// A program of the system's shell that runs these words, with the arguments it is given after them.
fn script<'a>(
    environment: impl IntoIterator<Item = (&'a str, Option<&'a str>)>,
    words: impl IntoIterator<Item = &'a str>,
) -> String {
    let mut script = String::new();
    if cfg!(windows) {
        // Otherwise it reads its own file in the language of the system.
        script += "@%SystemRoot%\\System32\\chcp.com 65001 >nul\r\n";
        for (name, value) in environment {
            script += &format!("@set \"{name}={}\"\r\n", value.unwrap_or_default());
        }
        script += "@";
        for word in words {
            script += &format!("\"{word}\" ");
        }
        script + "%*\r\n"
    } else {
        script += "#!/bin/sh\n";
        for (name, value) in environment {
            script += &match value {
                Some(value) => format!("export {name}='{value}'\n"),
                None => format!("unset {name}\n"),
            };
        }
        script += "exec ";
        for word in words {
            script += &format!("'{word}' ");
        }
        script + "\"$@\"\n"
    }
}

/// Asks a process to end, as a system that stops does.
#[cfg(unix)]
pub fn ask_to_end(pid: &str) {
    let kill = StdCommand::new("kill").args(["-s", "TERM", pid]).status();
    assert!(kill.unwrap().success());
}

/// Ends a process without asking it.
pub fn kill(pid: &str) {
    let mut kill = if cfg!(windows) {
        let mut kill = StdCommand::new("taskkill");
        kill.args(["/F", "/PID"]);
        kill
    } else {
        let mut kill = StdCommand::new("kill");
        kill.args(["-s", "KILL"]);
        kill
    };
    assert!(kill.arg(pid).output().unwrap().status.success());
}

pub fn runs(pid: &str) -> bool {
    if cfg!(windows) {
        let filter = format!("PID eq {pid}");
        let list = StdCommand::new("tasklist")
            .args(["/NH", "/FI", &filter])
            .output()
            .unwrap();
        // Without one, it says so in the language of the system.
        String::from_utf8_lossy(&list.stdout)
            .split_whitespace()
            .any(|word| word == pid)
    } else {
        let kill = StdCommand::new("kill").args(["-0", pid]).output().unwrap();
        kill.status.success()
    }
}

/// Who may do what with a file or a folder.
#[cfg(unix)]
pub fn mode(path: &Path) -> u32 {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).unwrap().permissions().mode() & 0o777
}

/// Puts a link to a file or a folder somewhere.
pub fn link(to: &Path, at: &Path) -> io::Result<()> {
    #[cfg(unix)]
    return std::os::unix::fs::symlink(to, at);
    #[cfg(windows)]
    if to.is_dir() {
        std::os::windows::fs::symlink_dir(to, at)
    } else {
        std::os::windows::fs::symlink_file(to, at)
    }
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
