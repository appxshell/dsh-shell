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
7. **Pairing without a screen** (agreed): the host prints a QR code and the pairing link it holds in the terminal; a
   device scans the code or pastes the link. From link's M1 the host also prints a short code to type. See
   [Pairing a device](#pairing-a-device).
8. **Forwarding a local address for a while** (after the first release): so people can sign in to a DeepSeek account
   on headless Linux without SSH.

## What is decided with link

- **Pairing and device identity** belong to link (pairing links, the device list, revocation), once per shell. DSH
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
- **A pairing page of DSH's own**: link builds the pairing link on a page that each app provides; what that asks of DSH
  is [below](#pairing-a-device).
- **Server and link details** (who manages devices, the key on headless Linux, per-device state, the host API, stream
  numbers) are on [server.md](server.md#agreed-with-link).
- **Other people joining a space later**: discussed with link when it needs servers to connect to each other;
  upstream's experimental LiveShare might be another way; not in the first release.

## Pairing a device

Decided in link (2026-12-24), in its records
[0016](https://github.com/appxshell/link/blob/main/docs/decisions/0016-pairing-link.md) and
[0017](https://github.com/appxshell/link/blob/main/docs/decisions/0017-short-code-through-discovery.md). How it works
inside is on link's [Identity and pairing](https://github.com/appxshell/link/blob/main/docs/design/identity-and-pairing.md);
this is what people see and what DSH provides.

- **One link, scanned or pasted.** The server offers a pairing link that works once and for a few minutes. The QR code
  holds it, for the phone's own camera; the same link is there as text, for a device that can't scan.
- **The app asks first.** Opening a pairing link never pairs by itself, since anyone can make one that leads to their own
  server. DSH Shell asks you before it joins, on link's own screen.
- **The short code comes in link's M1**, not in its M0. It finds the server through link's discovery service,
  so it needs that service, and it will be longer than six digits; link settles the length in M1. That the discovery
  service can carry it is unverified.

A phone opens DSH Shell from the link only if the link's own site names the app. So DSH provides:

| What                       | Where                                                          | Holds                                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A pairing page             | DSH's site                                                     | For a phone where the app didn't open: what to install, a button that copies the link to paste in the app, and on Android a button that opens the app |
| Two verification files     | The same site, under `/.well-known/`                           | `apple-app-site-association` and `assetlinks.json`, naming the app and its signing identities                                                         |
| The app's claim            | `"links"` in `app/nsh.json`                                    | The site and the page's path                                                                                                                          |
| The iPhone build's signing | The provisioning profile                                       | Associated Domains, which needs an Apple developer account                                                                                            |
| The page's address         | The server, which gives it to `link-core` when the host starts | The address link puts in front of every pairing link                                                                                                  |

- **The site never receives the secret.** It comes after the `#`, which browsers don't send to a site. Scripts on the page
  can read it, so the page loads none from elsewhere, analytics included, and sends nothing. One page therefore serves
  everybody's server.
- **Without the page**, a server can only give a text with no web address, to paste; scanning doesn't work.
- **Unverified**: whether Android's camera apps open DSH Shell directly. link measures it; where one doesn't, the page's
  buttons bring the person on into the app.

**The page's address is open.** Proposed: `https://dsh.xshell.app/pair`, on the site DSH has anyway
([ARCHITECTURE.md](../ARCHITECTURE.md#layout), `website/`), so there is one site to publish and one name for people to
recognise. The alternative is a site only for pairing, which separates the page from the rest of the website but is one
more to run. Settle it before the first phone build: released apps and servers carry the address, so changing it later
breaks scanning between old and new ones.
