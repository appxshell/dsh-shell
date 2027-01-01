# The boundary with link

link.xshell is the platform-layer package apps embed (repository appxshell/link, packages `xshell-link-nsh` and
`xshell-link-rust`), alongside ui.xshell, and it evolves together with DSH. For DSH, link is the channel between the
server and the apps: the server embeds `xshell-link-rust` as the host; DSH Shell on the phone, the web and every
computer is a client. There is no standalone link program; the relay is Link Relay in the link repository. dsh and dsh web have nothing to do with link.
link decides how devices connect and who each device is; DSH decides what they say once connected.

## What DSH needs from link

1. **A host in a headless process** (agreed): link offers `xshell-link-rust`, a pure Rust library with no NSH. The server
   compiles it in as the host and runs long on headless Linux and Docker; link hands the devices' requests to the
   server, which opens no port of its own.
2. **A client in NSH TSX**: on all six targets, with the HTTP requests the DSH protocol runs on. The client is a
   TSX API over a Rust nshm, so DSH's builds and CI install Rust.
3. **Device identity for the server**: every connection carries the paired device's identity, which the server uses
   to know who it is; revocation disconnects at once.
4. **Presence**: apps learn quickly when the server's computer is off or the server stopped. link reports only
   offline, without telling which, so DSH says "Server offline" and points to the computer and the server.
5. **Many to many**: an app can connect to several servers; a server serves many devices.
6. **The local connection goes through link too** (agreed): the desktop app on the server's computer connects through
   link locally, so DSH writes one kind of connection code.
7. **Pairing without a screen** (agreed): the host shows a pairing code in the terminal, as a QR code and as text; a
   device scans or pastes it. See [Pairing a device](#pairing-a-device).
8. **Forwarding a local address for a while** (after the first release): so people can sign in to a DeepSeek account
   on headless Linux without SSH.

## What is decided with link

- **Pairing and device identity** belong to link (pairing codes, the device list, revocation), once per shell. DSH
  draws the screens itself, since link's packages have none: pairing and the list of computers are in `app/computers/`.
  link has calls to list, rename and revoke a host's devices, for a screen still to come.
- **Who starts whom**: on the desktop the DSH Shell app starts the server, the server starts or connects to dsh web,
  and the link host lives in the server; on Linux systemd starts the server.
- **What the DSH protocol runs on**: HTTP requests that link carries on its own streams, with an answer that goes on for
  `Sync`; no port and no WebSocket.
- **Before link is ready**: DSH exposes no address; the desktop app reaches the server over the loopback, and headless
  Linux, phones and the web wait for link's first release.
- **The browser**: link supports browsers on a best-effort basis in its M2, so DSH's web app comes after the native
  ones.
- **Notifications for decisions** are not link's: DSH sends them, from the first release. We run a small push relay
  holding the Apple and Google push credentials; the server sends only a content-free "something needs you", and the
  phone fetches the details over link. The server stores push tokens by link device identity; `xshell-link-rust` reports
  revocations with the device's identity, and the server deletes that device's token. People who run their own Link
  Relay still use our push relay, because push credentials can only be ours.
- **Server and link details** (who manages devices, the key on headless Linux, per-device state, the host API, stream
  numbers) are on [server.md](server.md#agreed-with-link).
- **Other people joining a space later**: discussed with link when it needs servers to connect to each other;
  upstream's experimental LiveShare might be another way; not in the first release.

## Pairing a device

Decided in link (2027-01-01), in its record
[0023](https://github.com/appxshell/link/blob/main/docs/decisions/0023-one-pairing-code.md). How it works inside is on
link's [Identity and pairing](https://github.com/appxshell/link/blob/main/docs/design/identity-and-pairing.md); this is what
people see.

- **One code, scanned or pasted.** The server shows a pairing code that lets one device in, within five minutes: as a QR
  code, and as text for a device that can't scan.
- **Only inside the app.** The person scans with DSH Shell's own scanner or pastes the text there. That act is their
  consent, so the app pairs at once and asks nothing more. A code that came any other way is never used, since anyone can
  make one that leads to their own server.
- **No website takes part**: the code is no web address, and the phone's own camera does nothing with it.
