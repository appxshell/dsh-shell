# The host in the app

Proposed. Why is in [0013](../decisions/0013-host-is-a-library.md). This is what changes, in which order, and when it is
done. It moves with it to link's new packages, `xshell-link-rust` and `xshell-link-nsh`.

## Shape

```mermaid
flowchart TB
  phone[app on a phone<br/>client only] -- link --> host
  subgraph computer[a computer with dsh]
    app[desktop app] -- in process --> host
    cli[dsh-shell<br/>no screen] --> host
    host[dsh-host<br/>library] -- loopback --> dsh[dsh web with our plugin]
  end
```

One of the two programs holds the host at a time.

| Folder          | What                                       | Owns                                                                                                               | Never                                    |
| --------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| `host/`         | `dsh-host`, a Rust library                 | dsh's process and connection, which methods may be called, the protocol over link, pairing, the socket for control | A screen, a terminal, NSH, product logic |
| `cli/`          | `dsh-shell`, a Rust program                | Options, what it prints, the QR code in the terminal, the systemd service                                          | Anything the app would need too          |
| `app/ext/host/` | An nshm over `dsh-host`, for desktops only | Turning the library's calls into TSX's                                                                             | Decisions of its own                     |

`server/` goes: its modules move to `host/`, `src/main.rs` becomes `cli/`, and the tests, which all run a real dsh, move to
`tests/`: those of the agents never were the server's. `app/nsh.json` lists `app/ext/host` with `"targets"` for macOS, Windows and Linux, and the
app loads it with `import()`, so a phone's build has none of it.

## Folders

```
protocol/             the DSH protocol: proto sources, generating a TypeScript package and a Rust crate
plugin/src/           the dsh plugin
  protocol/           the protocol's methods, answered from records
  records/            what spaces and tasks there are, kept in dsh's storage
  spaces/ tasks/ decisions/ deliverables/
  roster/             the SuperAgent and the Bots
  agent-tools/        what agents can call
  sign-in/            lets the host in
host/src/             the host, a library
  dsh/                finding, starting, signing in to and talking to dsh
  service/            the methods an app may call, and the host's status
  link/               the service as HTTP to paired devices; pairing and the device list
  control/            the socket in the state folder, both ends
  setup/              what is missing for dsh to work, and installing the plugin
cli/src/              dsh-shell
app/                  the app, for every target
  ext/host/           the host as a module for TSX, on desktops only
  connection/         how the app reaches a host: this computer's, or another's over link
  computers/          this computer and the joined ones: pairing, scanning, devices, status
  setup/              the first start, and what this computer lacks
  desktop/            tray, quitting, starting at login
  home/ spaces/ tasks/ decisions/ deliverables/ bots/ settings/
  locales/
tests/                the plugin, the host and the two programs, against a real dsh and a scripted model
tools/                the gate
push-relay/ website/  later, each on its own
```

Inside `host/`, `link` and `control` use `service`, `service` uses `dsh` and `setup`, and nothing points back; `control`
also passes link's pairing and device list on. In the app,
areas use `connection`, never `ext/host` or link's client directly; only `connection`, `computers`, `setup` and `desktop`
know that there are computers. The gate checks the rules between parts:

| Part             | May depend on                                                            |
| ---------------- | ------------------------------------------------------------------------ |
| `protocol/`      | Nothing of ours                                                          |
| `plugin/`        | `protocol/`                                                              |
| `host/`          | `protocol/`, `xshell-link-rust`                                          |
| `cli/`           | `host/`                                                                  |
| `app/ext/host/`  | `host/`, NSH                                                             |
| `app/`, the rest | `protocol/`, `xshell-link-nsh`, `xshell-ui` and, on desktops, `ext/host` |
| `tests/`         | Everything                                                               |

What the host and the plugin share besides the protocol, the sign-in file and its proof, is written down in
`docs/reference/sign-in.md` and tested with a real dsh.

**Words.** "Server" becomes **host**, as in link: the computer whose dsh your devices use. The app says "this computer"
and "your computers".

## The library

| Name                                         | What it does                                                                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Host::start(config)`                        | Connects to dsh or starts it, and starts link. Returns at once; `status` tells the rest. Fails only when this can never work, such as when another program holds the host |
| `Host::status()`, `changes()`                | What stands between the person and their work, and a signal that it changed                                                                                               |
| `Host::call(method, request)`                | A method of the DSH protocol, for the app in the same process                                                                                                             |
| `Host::sync()`                               | The protocol's changes, likewise                                                                                                                                          |
| `create_code`, `devices`, `rename`, `revoke` | link's, passed on                                                                                                                                                         |
| `Host::stop()`                               | Says goodbye to the devices, then stops the dsh it started. One it only connected to goes on                                                                              |

`status` is one of: starting; ready; dsh isn't installed; the plugin is missing or of another version; no model key; dsh is
offline, with the reason. Link has a status of its own beside it: without a network the app still works on its own
computer.

## The protocol over link

HTTP, by the paths A2A gives its own methods in `a2a.proto`, and the same style for ours:

| Request                         | Method                                                       |
| ------------------------------- | ------------------------------------------------------------ |
| `GET /tasks`, `GET /tasks/{id}` | ListTasks, GetTask                                           |
| `GET /spaces`                   | ListSpaces                                                   |
| `GET /deliverables?spaceId=…`   | ListDeliverables, every space's without it                   |
| `GET /sync`                     | Sync: one JSON frame on each line, for as long as it is read |

The host is an axum router given to link's `Host::serve`. An error is an HTTP status with the name and message that the
protocol has now. The stream handling in `server/src/session` is then no longer ours. In the app `lines.ts`
stays: an answer's bytes come in pieces of any size, and cutting them into lines is still to do.

In the app, `Connection` stays the one seam, with an adapter for this computer and one for a computer over link. Nothing
above it knows which it has.

## On a desktop

1. **First start.** "Use DSH on this computer", or "Connect to another computer". The app remembers the answer.
2. **This computer.** The app looks for dsh, and leads through what is missing, one thing at a time: installing dsh,
   adding our plugin, a model key. It changes nothing without a yes.
3. **Ready.** The default Space opens. No pairing.
4. **Add a phone.** The app shows a pairing code, as a QR code and as text.
5. **Closing the window** leaves the app in the menu bar or tray, where it shows whether it is ready, opens the window and
   quits. Starting at login is offered, and off until chosen.
6. **Quitting** asks first when tasks are running, since they stop.
7. **After a crash** the next start finds the dsh that is still running, by the file our plugin writes, and its sessions
   with it. The app then hasn't started it and wouldn't stop it, so the host keeps a note of the dsh it started and takes it
   over.
8. **What dsh prints** as errors goes to a log file of limited size in the state folder, since nobody sees the output of
   an app.

A program opened from the Finder or a Start menu doesn't have the PATH of a terminal, so `dsh` and Node.js are looked for
in the person's login shell and in the usual folders too. A path can be given in the settings.

## On a computer without a screen

```sh
dsh-shell run                 # the host, in the foreground; what the systemd service runs
dsh-shell pair                # a code to scan or paste, from the host that is running
dsh-shell status
dsh-shell devices             # list, rename, revoke
dsh-shell install-service     # a systemd user service
```

- All but `run` and `install-service` talk to the running host through a socket in its state folder, which only its user
  can open.
- Options: the path of dsh, the name, relays or none, the state folder.
- Needs dsh with our plugin and a model key, set up by dsh's own commands; `status` says what is missing.
- Linux first. macOS comes with it; Windows without a screen waits until someone asks.

**When the desktop app opens on a computer where `dsh-shell` runs**, link's state folder is held and the app's host can't
start. The app says that DSH is already running here and connects to it over link, with a code that it gets through the
same socket.

## Steps

Each is a pull request that leaves everything working.

1. **dsh 0.4.1 and the app's first screens**: what is done and not yet committed.
2. **link's new packages**: the names, pairing by code with a scanner, the protocol as HTTP. Still with `server/`.
3. **`host/` and `cli/`** from `server/`, with `pair`, `status` and `devices` through the socket, and the service.
4. **The host in the desktop app**, in two parts:
   - **It works**: the nshm, the adapter for this computer, the first start, saying what is missing, a code for a phone, and
     connecting to a `dsh-shell` that already runs.
   - **It behaves like a desktop app**: the tray, asking before quitting stops tasks, starting at login, taking over the dsh
     of a host that was killed, and dsh's log.
5. **Setting up dsh from the app**: finding it, the plugin, the model key. Built, but for the path of dsh in the settings.

## Done when

- On a Mac with dsh, the app opens the default Space with no pairing and no second program.
- An iPhone scans the Mac's code, sees the same spaces, and is connected again after the Mac has slept.
- On Linux without a screen, `dsh-shell` runs as a service, survives a restart, and a phone pairs with it.
- Killing the app and opening it again leaves one dsh and every session.
- The tests against a real dsh and upstream's scripted model pass for the library, and the gate fails when `host/` depends
  on NSH or a phone's build contains it.

## Found out first

On macOS on Apple silicon, with dsh 0.4.1-alpha.1 and NSH 0.12.0, on 2027-01-02. Linux and Windows are still to be tried.

| Question                                                                               | Answer                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does dsh end when the app that started it is killed?                                   | No. It goes on, the next host connects to it, and since that one hasn't started it, it doesn't stop it either: the note in step 7 of the desktop is needed |
| Does `"targets"` keep the host out of a phone's build, and does `import()` type check? | Yes, both. None of the host's text is in an app for the iOS simulator. The crate has to be a member of our Cargo workspace                                 |
| Do link's two packages, each with its own copy of the core, run in one process?        | Yes. A client paired with the host in its own app and read `/spaces` from it, and the host started again after it had stopped                              |
| How much memory do dsh and the host need?                                              | dsh about 310 MB when idle. The host adds 1 to 2 MB to the app, and `dsh-shell` takes about 25 MB                                                          |

## Not in this

Notifications, files, answering decisions and speaking in a space: they come after, on this structure. So do packages and
an installer.
