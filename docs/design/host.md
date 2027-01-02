# Host

The host is the Rust library `dsh-host`, in two programs: the desktop app, and `dsh-shell` for computers without a screen
(decided 2027-01-01, [0013](../decisions/0013-host-is-a-library.md);
[what is to come](../specs/2027-01-01-host-in-the-app.md)). Since the plugin implements the protocol (decided 2026-12-22),
it has six duties: holding or connecting to dsh web, signing in to dsh, checking and installing the plugin, carrying the
apps' calls and the event stream to the plugin over link, sending files, and sending notifications. It runs no agents and
stores no business data; it keeps only a small state per device (permissions, push token) in its own folder. link provides
when a device was last online.

## Modules

| Module         | Does                                                                                                                                                                                     | Where                                                |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| dsh connection | Holds (starts dsh web as a child process on the loopback, or takes over one that a killed host left) or connects (to a running one); signs in, keeps alive, reconnects                   | Built: `host/src/dsh/`                               |
| Service        | The plugin's methods that an app may call, by an allowlist; checks the plugin's versions when it opens `Sync`; says what stands between the person and their work, and goes on trying    | Built: `host/src/service/`                           |
| link           | Identity key, trusted devices, pairing, and the service as HTTP for paired devices                                                                                                       | Built: `host/src/link/`, on `xshell-link-rust`       |
| Control        | How another program of the same user reaches the running host: status, a pairing code, the devices, renaming and revoking. A Unix socket in the state folder that only the user can open | Built: `host/src/control/`; on Windows to come       |
| Event bridge   | Watches the plugin's event stream for what needs a notification. Each device's `Sync` is a subscription of its own to the plugin, so nothing is fanned out here                          | To come                                              |
| Push           | Devices register push tokens; a task entering Needs you sends a content-free notification through the push relay; a revoked device's token is deleted                                    | To come, on the push relay                           |
| Setup          | Finds what is missing for dsh to work; with your yes, adds the plugin it brings and gives dsh a model key                                                                                | Built: `host/src/setup/`, on upstream's `dsh plugin` |

## Processes and stack

- **Desktop**: the app holds the host in its own process, through `app/ext/host`, once the person chose to use DSH on this
  computer, and remembers that. Where `dsh-shell` already holds the state folder, the app gets a code through the control
  socket and is its client over link. While the app is the host, closing its window leaves it running, in the menu bar or
  tray; quitting it stops the host and its dsh, and asks first when something is under way
  ([what it looks like](interaction.md#the-menu-bar-or-tray)). Logging out or shutting the computer down asks nothing: the
  system ends dsh too, and one that it leaves is taken over at the next start.
- **Headless Linux**: `dsh-shell run`, which `dsh-shell install-service` makes a systemd user service. It keeps the PATH
  that the person had when they installed it, since dsh and Node.js are often only there, and asks systemd to go on
  after they log out. On Windows `dsh-shell` only says to use the app. `pair`, `status` and `devices` talk to the running host and never edit its files. A future Docker
  image keeps the state folder on a persistent volume, or every device must pair again after the container is rebuilt.
- **The state folder** is `dsh-shell` among the user's state (`~/.local/state` on Linux, `~/Library/Application Support` on
  macOS): link's files in `link/`, the socket `control.sock`, and `dsh.json`, the note of the dsh that the host started. In
  the app also `dsh.log`, what dsh writes to its error output, since nobody sees an app's. At 1 MB it starts over and what
  was in it goes to `dsh.log.old`; dsh writes to it directly, so that it can go on without the host. `dsh-shell` leaves that
  output to systemd's journal. One host at a time has the folder.
- **Rust crates**: tokio (iroh, under `xshell-link-rust`, uses it too); axum for the requests that link and the socket
  carry; reqwest for dsh web's HTTP API and for asking through the socket; tokio-tungstenite for the event stream's
  WebSocket; prost for the protocol types, with its serde companion for proto JSON.

## Key flows

1. **Start** (built): start the link host, which fails at once when another program holds the state folder; then connect to
   the dsh web that is running or start one, sign in (see [How the host reaches dsh](#how-the-host-reaches-dsh)), and check
   the plugin's version and that dsh has a model to ask. Whatever is missing is the host's status, and the host goes on
   looking until it is there ([Setting up dsh](#setting-up-dsh)). Asking a device to install the plugin is to come.
2. **Pair** (built): `dsh-shell pair` shows a pairing code in the terminal, as a QR code and as text, for as long as it runs
   and at most five minutes; the desktop app shows the same when the person chooses to add a device. The device scans or pastes the code in DSH Shell and
   joins the trusted list with full control by default. In the first release every paired device can list, rename and
   revoke devices, but a new one is added only at the host, where the code is shown. See
   [Pairing a device](link.md#pairing-a-device).
3. **A device connects**: it opens `Sync`, whose first frame has the versions, reads the lists, and follows the changes
   (built). To come: it sends the last sequence it received and gets the changes since; if the plugin no longer has
   changes that old, it reads everything first.
4. **A call**: the device sends an HTTP request over link; the host has a path for each method it lets through, calls the
   plugin's Remote method, and returns the result (built). link provides the device's identity; there is no separate sign-in.
5. **A file**: the device calls `OpenFile` for one piece after the other, 1 MiB at most, and the host passes each call to the
   plugin like any other (built). So the host needs nothing of its own for files: a piece is a request, which link runs beside
   `Sync`, and a device that lost link goes on with the piece it was at.
6. **A notification**: the event bridge sees a task enter Needs you and asks the push relay to notify every device with
   a token, saying only that something needs you and which space; the device fetches the details over link.
7. **dsh drops**: the host tells devices that it is online but dsh isn't; apps become read-only; the host
   reconnects or restarts dsh, then sends what was missed.
8. **A device is revoked**: link closes its connections at once and signals that something changed. The host reads link's
   device list, on that signal and on every start, and deletes the permissions and push token of devices no longer on it.

## Setting up dsh

Built, and tried on Linux. People install dsh themselves (decided); what the host can do waits for their yes. The app leads
through it, one thing at a time ([what it looks like](interaction.md#setting-up-dsh)), and `dsh-shell status` says what is
missing.

| What is missing               | How the host finds out                                                 | What takes it away                                                                         |
| ----------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Node.js, or a version for dsh | dsh doesn't start, and `node --version` isn't what dsh's manifest asks | The person installs it from nodejs.org                                                     |
| dsh                           | There is no such program                                               | The command that the host gives: `npm install --global @deepseek-ai/dsh@<version>`         |
| The right version of dsh      | dsh doesn't start or has no plugin, and `dsh --version` is another     | The same command; for a dsh that is newer than we know, a newer DSH Shell                  |
| pnpm                          | dsh has no plugin, and there is no such program                        | It is in the command for dsh when it isn't there, otherwise a command of its own           |
| Our plugin, or its version    | `Sync` can't be opened, or starts with other versions                  | The host adds the one it brings ([how](plugin.md#installing))                              |
| A model key                   | `models/catalog` is empty                                              | The person gives a key of DeepSeek's. dsh tries it and keeps it with its other credentials |

- **Commands** name the version of dsh that our plugin is made for, and pnpm 10, which dsh adds plugins with and doesn't bring.
  Where the person may not write in npm's folder for programs, as with the Node.js from nodejs.org on a Mac, the command
  installs into `~/.local`, where the host looks as well. On Windows it says `npm.cmd`, since PowerShell takes `npm` for a
  script and runs none unless someone has allowed it. To update a dsh that someone put there with more rights, it has
  `sudo`.
- **Adding the plugin** stops the host's dsh, runs `dsh plugin --profile web`, and waits a moment before it starts dsh again:
  a dsh that the person runs themselves takes the plugin up while it runs (2.4 seconds, tried 2027-01-02), tells of itself
  then, and is the one that the host connects to. So there aren't two on one folder. One that already had another version of
  the plugin loaded needs a new start, which is left to the person.
- **The key** goes from the app to the library and from there to dsh, and nowhere else: it is in no log, status or
  message, and no device can send or read one, since the protocol has no method for it. dsh first asks DeepSeek for its
  list of models with it, which costs nothing. A key that is refused isn't kept, nor one that can't be tried because
  DeepSeek can't be reached. With `DEEPSEEK_BASE_URL` set, it is tried there, as dsh would use it.
- **Other providers and a DeepSeek account** are set up in dsh's own web interface; signing in to an account from here is to
  come.

## How the host reaches dsh

Verified by the tests in `tests/`, 2026-12-26 against dsh 0.4.0-rc.1 on Linux and 2026-12-31 against
0.4.1-alpha.1 on macOS:

- **Which dsh**: the one that a host before this one started and couldn't stop, since it was killed; then the one that the
  person runs with our plugin in it; otherwise one the host starts. The host follows the person's dsh through restarts, waits
  for it while it is stopped, and never stops it. A running dsh without the plugin
  isn't seen, and the host starts another beside it on the same folder, until the plugin is added.
- **Finding it**: by the path in the options, otherwise `dsh` in PATH. A program opened from the Finder or a launcher doesn't
  have a terminal's PATH, so when `dsh` or Node.js isn't in it the host asks the person's login shell for its PATH, and
  adds the usual folders. On Windows it reads the PATH that installers keep in the registry, which an app that is open
  doesn't hear of. npm's commands are `.cmd` files there, and the host looks for those.
- **Holding**: `dsh --profile web --no-open --host 127.0.0.1 --port 0` prints `http://127.0.0.1:<port>/?token=<token>`
  once it is ready. The host reads the address from there, starts dsh again when it dies, and stops it with SIGTERM,
  which dsh answers by saving its work. On Windows there is no such signal: dsh is ended at once, with everything that it or
  npm's `dsh.cmd` has started, and nothing that the host starts shows a window of its own (unverified there).
- **Taking over**: a host writes down the address of the dsh it starts, and removes the note when it has stopped it. The next
  one compares it with the files that our plugin writes, and has dsh prove itself as any running one. It then holds that dsh
  as its own: starts another when it dies, and stops it by the process id in the file's name. On Windows `taskkill` ends it
  (unverified there). A dsh without our plugin writes no file, so one that is left behind isn't found.
- **Signing in to a dsh it started**: `GET /connect?token=…&interactions=answer`, with the launch token from the
  printed address, gives a cookie for one connection. It opens a single `/api/remote.mux` socket and is revoked when
  that socket closes, so every reconnection signs in again.
- **Signing in to a running dsh**: by a file that our plugin writes in dsh's folder, with dsh's address and a secret made
  for this run. What is in it, how dsh proves that it is the one, and what the secret protects are in
  [Sign-in](../reference/sign-in.md).
- **Calls** are `POST /api/<namespace>/<method>`; **streams** share the socket as JSON frames. A Rust client on
  tokio-tungstenite carries both. dsh pings every two seconds and drops a socket that leaves two unanswered, so one task
  owns the socket and never waits for a reader: a subscription that falls 4096 items behind is closed, and its reader
  subscribes again.
- **Approvals and questions** come on dsh's own event stream, `$events`, to every connected client; the first answer
  counts. A connection that comes back is told again what still waits. Announcements made in between are lost.
- **Sessions outlive** the connection and dsh: a later connection, or the same dsh started again, lists the session,
  reads its history and goes on. What dsh has streamed but not yet written is lost if it is killed.
- **A model to ask**: `models/catalog` lists a provider's models once it has a key, or the account it needs, without trying
  either. dsh doesn't tell when that changes, so the host looks again every few seconds while there is none.
- **Signed in to dsh isn't signed in to a DeepSeek account.** `account/getState` tells whether one is; signing in to
  one is not tried yet.

## Agreed with link

Decided with link (2026-12-22):

1. **Who manages devices**: in the first release, every paired device can list, rename and revoke devices.
   `xshell-link-rust` leaves a callback so the host can refuse by permission later. Adding one is done only at the host,
   which alone makes pairing codes (changed 2026-12-31 by link's
   [0023](https://github.com/appxshell/link/blob/main/docs/decisions/0023-one-pairing-code.md)).
2. **The key on headless Linux**: the system keychain when there is one; otherwise a plaintext file only its user can
   read (folder 700, file 600; the host refuses to start when they are looser); or read from a systemd credential or a
   Docker secret. Encrypted storage comes later. Anyone who can read the file can act as the host.
3. **Per-device state**: the host stores permissions and push tokens by device identity; `xshell-link-rust` stores only
   the device list. Revocation deletes them; every start reconciles with the list. link knows when each device was last
   online, so the host doesn't store it.

link's plan (what is built is in link's own reference):

- **Start and stop**: key storage, device list folder, relay address, accepted protocol names; stopping tells devices
  before disconnecting.
- **Pairing codes**: the text, which is also the QR code's content, and an expiry; cancellable.
- **Devices**: list (identity, name, platform, joined, last online), rename, revoke. Done from a device, these go
  over link's management protocol, which DSH doesn't implement.
- **Changes**: no events for paired, revoked, connected or a changed path. A signal says that something changed, and the
  host reads the devices and each one's presence as they are now.
- **Streams**: accept and open bidirectional and unidirectional streams with the peer's identity; iroh's stream types
  directly, with priorities and abort.
- **Path**: whether the connection is direct or relayed, and the round-trip time.

Stream numbers (unverified: link read iroh 1.7 and noq 1.7's source; link's M0a measures them):

- At most 100 bidirectional and 100 unidirectional streams open per side by default; beyond that, opening waits
  rather than failing.
- Each stream has its own receive window, about 1.25 MB, so a slow file write never stalls `Sync`.
- Priority is set by the sender for what it sends: the host sets `Sync` high and files low.
- Relayed connections share one TCP connection, so loss stalls every stream and bandwidth is shared; hence one or two
  file streams per device.
- Files go in pieces of 1 MiB, each a request of its own. Tested with both ends on one computer; over a slow relay it isn't
  measured.

## Open questions

1. **Updating the host**: on the desktop it updates with the app; on Linux, packages or self-update, decided in M1.
