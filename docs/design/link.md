# The boundary with link

link.xshell is the platform-layer package apps embed (repository appxshell/link, package `xshell-link`), alongside
ui.xshell, and it evolves together with DSH. For DSH, link is the channel between the server and the apps: the server
embeds `link-core` as the host; DSH Shell on the phone, the web and every computer is a client. There is no
standalone link program; the relay is Link Relay in the link repository. dsh and dsh web have nothing to do with link.
link decides how devices connect and who each device is; DSH decides what they say once connected.

## What DSH needs from link

1. **A host in a headless process** (agreed): link splits out `link-core`, a pure Rust library with no NSH, wrapped as
   an nshm for apps. The server compiles `link-core` in as the host and runs long on headless Linux and Docker; link
   hands client connections to the server, which opens no port of its own.
2. **A client in NSH TSX**: on all six targets, with the request-response and bidirectional streams the DSH protocol
   runs on. The client is a TSX API over a Rust nshm, so DSH's builds and CI install Rust.
3. **Device identity for the server**: every connection carries the paired device's identity, which the server uses
   to know who it is; revocation disconnects at once.
4. **Presence**: apps learn quickly when the server's computer is off or the server stopped. link reports only
   offline, without telling which, so DSH says "Server offline" and points to the computer and the server.
5. **Many to many**: an app can connect to several servers; a server serves many devices.
6. **The local connection goes through link too** (agreed): the desktop app on the server's computer connects through
   link locally, so DSH writes one kind of connection code.
7. **Pairing without a screen** (link is adding it): the host prints a QR code and a short code in the terminal; a
   device scans or types it.
8. **Forwarding a local address for a while** (after the first release): so people can sign in to a DeepSeek account
   on headless Linux without SSH.

## What is decided with link

- **Pairing and device identity** belong to link (scanning to pair, the device list, revocation), once per shell. DSH
  embeds link's connection management screens rather than building its own. link's client examples have no separate
  calls to list, rename or revoke devices; if DSH ever draws that screen itself, link adds those three calls.
- **Who starts whom**: on the desktop the DSH Shell app starts the server, the server starts or connects to dsh web,
  and the link host lives in the server; on Linux systemd starts the server.
- **What the DSH protocol runs on**: link's own streams, not HTTP plus WebSocket.
- **Before link is ready**: DSH exposes no address; the desktop app reaches the server over the loopback, and headless
  Linux, phones and the web wait for link's first release.
- **The browser**: link supports browsers on a best-effort basis in its M2, so DSH's web app comes after the native
  ones.
- **Notifications for decisions** are not link's: DSH sends them, from the first release. We run a small push relay
  holding the Apple and Google push credentials; the server sends only a content-free "something needs you", and the
  phone fetches the details over link. The server stores push tokens by link device identity; `link-core` reports
  revocations with the device's identity, and the server deletes that device's token. People who run their own Link
  Relay still use our push relay, because push credentials can only be ours.
- **Server and link details** (who manages devices, the key on headless Linux, per-device state, the host API, stream
  numbers) are on [server.md](server.md#agreed-with-link).
- **Other people joining a space later**: discussed with link when it needs servers to connect to each other;
  upstream's experimental LiveShare might be another way; not in the first release.
