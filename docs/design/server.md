# Server

The server is one Rust binary, the same on the desktop and on headless Linux. Since the plugin implements the
protocol (decided 2026-12-22), it has six duties: holding or connecting to dsh web, signing in to dsh, checking and
installing the plugin, carrying the apps' calls and the event stream to the plugin over link, sending files, and
sending notifications. It runs no agents and stores no business data; it keeps only a small state per device
(permissions, push token) in its own folder. link provides when a device was last online. The server's existence,
language and duties are decided; the module design below is proposed.

## Modules

| Module          | Does                                                                                                                                                                                                                                                                       | Built on                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| link host       | Identity key, trusted devices, pairing, accepting connections; every stream carries the peer device's identity                                                                                                                                                             | `link-core`                             |
| Device session  | One session per device: version handshake, the `Sync` stream, the last frame the device received                                                                                                                                                                           | Ours                                    |
| Relay           | Passes a device's method calls to the plugin's Remote methods through an allowlist, and the results back                                                                                                                                                                   | HTTP client                             |
| dsh connection  | Holds (starts dsh web as a child process on the loopback) or connects (to a running one); signs in, keeps alive, reconnects. Built: `server/src/dsh/`                                                                                                                      | Child process, HTTP                     |
| Event bridge    | Subscribes to the plugin's event stream and fans it out to each device's `Sync` stream; in memory only                                                                                                                                                                     | WebSocket client                        |
| Files           | Reads deliverable files in chunks and sends them on a separate stream                                                                                                                                                                                                      | The plugin's or upstream's file reading |
| Push            | Devices register push tokens; a task entering Needs you sends a content-free notification through the push relay; a revoked device's token is deleted                                                                                                                      | The push relay                          |
| Install         | Checks the plugin is present and current; with your yes, calls upstream's install                                                                                                                                                                                          | `installBundle`                         |
| Local control   | The command line (status, pairing, devices, revoke, logs) talks to the running server and never edits the device list's files; a local control interface for the desktop app (status, quit). Renaming, revoking and inviting from a device use link's own control protocol | Ours                                    |
| Config and logs | A config file (dsh folder, relay address, push relay address) and rotated logs; no telemetry                                                                                                                                                                               | Ours                                    |

## Processes and stack

- **Desktop**: the DSH Shell app starts the server with NSH's `process.spawn`; the server starts dsh web or connects to
  a running one. Closing the window leaves the server running; quitting from the menu bar or tray stops it, after it
  stops the dsh it started.
- **Headless Linux**: a systemd user service; otherwise the same. The identity key is stored as link decides (below).
  A future Docker image keeps link's folder on a persistent volume, or every device must pair again after the
  container is rebuilt.
- **Rust crates**: tokio (iroh, under `link-core`, uses it too); reqwest for dsh web's HTTP API; tokio-tungstenite for
  the event stream's WebSocket; prost for the protocol types, with its serde companion for proto JSON.

## Key flows

1. **Start**: read the config, start or connect to dsh web, exchange its launch token for a cookie (see [How the server
   reaches dsh](#how-the-server-reaches-dsh)), check the plugin version, start the link host, ready. If the plugin is missing or outdated, wait in "needs install" until a
   device connects to ask you.
2. **Pair**: run the pair command in a Linux terminal or tap Pair in the desktop app; link shows a QR code and a short
   code; the device scans it, joins the trusted list, and gets full control by default. In the first release every
   paired device can add devices and revoke others.
3. **A device connects**: it opens a control stream and sends the DSH protocol version, the A2A version and the last
   sequence it received; the server opens `Sync`, sends the changes since that sequence from the plugin, then live
   events. If the plugin no longer has changes that old, the device reads everything first.
4. **A call**: the device sends a method and arguments on a request stream; the server checks the allowlist, calls the
   plugin's Remote method, and returns the result. link provides the device's identity; there is no separate sign-in.
5. **A file**: the device calls `OpenFile`; the server reads it in chunks (256 KB to start) and sends them on a separate
   stream; the device checks the checksum. File streams have lower priority than `Sync`, with at most one or two at a
   time per device.
6. **A notification**: the event bridge sees a task enter Needs you and asks the push relay to notify every device with
   a token, saying only that something needs you and which room; the device fetches the details over link.
7. **dsh drops**: the server tells devices that it is online but dsh isn't; apps become read-only; the server
   reconnects or restarts dsh, then sends what was missed.
8. **A device is revoked**: `link-core` reports it; the server closes that device's streams and deletes its permissions
   and push token. On every start the server also checks link's device list and clears devices no longer on it.

## How the server reaches dsh

Verified 2026-12-23 against dsh 0.3.0-rc.4, by the tests in `server/tests/`:

- **Holding**: `dsh --profile web --no-open --host 127.0.0.1 --port 0` prints `http://127.0.0.1:<port>/?token=<token>`
  once it is ready. The server reads the address from there, starts dsh again when it dies, and stops it with SIGTERM,
  which dsh answers by saving its work. On Windows there is no such signal and dsh is ended at once (unverified there).
- **Signing in**: `GET /connect?token=…&interactions=answer` gives a cookie for one connection. It opens a single
  `/api/remote.mux` socket and is revoked when that socket closes, so every reconnection signs in again.
- **The launch token is made anew on every start and is only printed.** dsh's folder keeps the key that signs its
  cookies, not a token, so reading the folder doesn't sign the server in to a dsh that is already running, as
  [0004](../decisions/0004-dsh-web-api.md) expected. For now the person gives the address dsh printed, in
  `DSH_SHELL_DSH_URL`; when that dsh restarts, the server has to be given the new one.
- **Calls** are `POST /api/<namespace>/<method>`; **streams** share the socket as JSON frames. A Rust client on
  tokio-tungstenite carries both. dsh pings every two seconds and drops a socket that leaves two unanswered, so one task
  owns the socket and never waits for a reader: a subscription that falls 4096 items behind is closed, and its reader
  subscribes again.
- **Approvals and questions** come on dsh's own event stream, `$events`, to every connected client; the first answer
  counts. A connection that comes back is told again what still waits. Announcements made in between are lost.
- **Sessions outlive** the connection and dsh: a later connection, or the same dsh started again, lists the session,
  reads its history and goes on. What dsh has streamed but not yet written is lost if it is killed.
- **Signed in to dsh isn't signed in to a DeepSeek account.** `account/getState` tells whether one is; signing in to
  one is not tried yet.

## Agreed with link

Decided with link (2026-12-22):

1. **Who manages devices**: in the first release, every paired device can add devices and revoke others. `link-core`
   leaves a callback so the server can refuse by permission later.
2. **The key on headless Linux**: the system keychain when there is one; otherwise a plaintext file only its user can
   read (folder 700, file 600; the host refuses to start when they are looser); or read from a systemd credential or a
   Docker secret. Encrypted storage comes later. Anyone who can read the file can act as the server.
3. **Per-device state**: the server stores permissions and push tokens by device identity; `link-core` stores only
   the device list. Revocation deletes them; every start reconciles with the list. link knows when each device was last
   online, so the server doesn't store it.

link's plan (not built yet):

- **Start and stop**: key storage, device list folder, relay address, accepted protocol names; stopping tells devices
  before disconnecting.
- **Pairing invitations**: QR code content, a 6-digit short code, an expiry; cancellable.
- **Devices**: list (identity, name, platform, joined, last online), rename, revoke. Done from a device, these go
  through link's control protocol, which DSH doesn't implement.
- **Events**: paired, revoked, connected, disconnected, switched between direct and relayed, each with the device's
  identity.
- **Streams**: accept and open bidirectional and unidirectional streams with the peer's identity; iroh's stream types
  directly, with priorities and abort.
- **Path**: whether the connection is direct or relayed, and the round-trip time.

Stream numbers (unverified: link read iroh 1.7 and noq 1.7's source; link's M0a measures them):

- At most 100 bidirectional and 100 unidirectional streams open per side by default; beyond that, opening waits
  rather than failing.
- Each stream has its own receive window, about 1.25 MB, so a slow file write never stalls `Sync`.
- Priority is set by the sender for what it sends: the server sets `Sync` high and files low.
- Relayed connections share one TCP connection, so loss stalls every stream and bandwidth is shared; hence one or two
  file streams per device.
- 256 KB chunks are fine.

## Open questions

1. **Signing in to a dsh that is already running**, without asking the person for its address. Proposed: our plugin
   registers an authentication only the server uses, which upstream supports; until it exists, the address in
   `DSH_SHELL_DSH_URL`. The other way, signing a cookie with the key in dsh's folder, needs no plugin but copies a
   private format of dsh's.
2. **A server that is killed** leaves the dsh it started running, and the next start adds a second one on the same
   folder, which can't write to sessions the first still holds. To settle with the desktop app's background process.
3. **Updating the server**: on the desktop it updates with the app; on Linux, packages or self-update, decided in M1.
