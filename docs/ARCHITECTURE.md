# DSH Shell Architecture

DSH Shell is a personal agent for everyday people, built on DeepSeek Harness (dsh). It has five parts: the app on
each device, link between devices, the server on the user's machine, the user's own dsh, and our dsh plugin. Terms
are defined in [GLOSSARY.md](GLOSSARY.md); what the product does and why is in [design/](design/README.md); why the
hard-to-undo choices were made is in [decisions/](decisions/).

The repository holds only documents today. The folders under [Layout](#layout) are where code goes when it arrives;
each folder is created with its first code, not before.

## Parts

| Part       | Written in                                    | Runs on                                        | Owns                                                                                                          | Never                                                |
| ---------- | --------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| App        | NSH, TSX; components from ui.xshell           | Phone, web, every computer                     | Every screen; speaks only the DSH protocol                                                                    | Talks to dsh; keeps conversations or model keys      |
| link       | appxshell/link (`xshell-link`, `link-core`)   | Embedded in the app (client) and server (host) | Pairing, device identity, presence, direct or relayed connections                                             | Reads the DSH protocol; touches dsh                  |
| Server     | Rust, one binary                              | Desktop (background process), headless Linux   | Holding or connecting to dsh web, signing in, installing the plugin, relaying calls and events, files, pushes | Runs agents; stores business data                    |
| dsh        | Upstream, installed by the user, never forked | The server's machine                           | Sessions, models, tools, permissions, accounts and keys, upstream plugins                                     | Is reached by anything but the server; talks to link |
| dsh plugin | TypeScript, to the upstream plugin rules      | Inside the user's dsh                          | SuperAgent and Bot presets, the Bot roster, rooms, tasks, decisions, deliverables, memory, schedules          | Changes dsh itself                                   |
| Push relay | Rust service, run by us                       | Our server                                     | Sending content-free notifications through Apple's and Google's push services                                 | Sees message content; shares code with Link Relay    |

## Stack

**App**: one NSH app in TSX for every target; Rust only as nshm crates in `app/ext/` where TSX should not do the work
_Avoid_: React and DOM APIs, components of our own that belong in ui.xshell, a second app per platform

**Server**: Rust on tokio; `link-core` compiled in as the link host; HTTP and WebSocket clients for dsh web
_Avoid_: Node.js, a headless NSH process, a second program for link

**dsh access**: dsh web's API over the local loopback, through our plugin's Remote methods
_Avoid_: forking or patching dsh; the dsh SDK except as a fallback; ACP; exposing dsh beyond the loopback

**Business logic**: in the dsh plugin, next to the agents it drives
_Avoid_: agent logic or a datastore in the server

**Protocol**: protobuf on the A2A v1.0 data model (`lf.a2a.v1`), with DSH's own extensions; prost for Rust, Buf's
TypeScript generator for TSX; proto JSON on the wire; carried on link's streams
_Avoid_: a protocol that renames A2A's types or states; HTTP or a second transport beside link

**Notifications**: our push relay, content-free; details fetched over link
_Avoid_: push credentials in the server; content in a notification

**Toolchain**: Bun 1.5+ for TypeScript (install, format, lint, type check, test); cargo, rustfmt and clippy for Rust;
the `nsh` CLI for the app
_Avoid_: Node.js, npm, Vite+, separate formatters or linters

## Layers

```mermaid
flowchart LR
  app[app] --> protocol
  plugin --> protocol
  server --> protocol
  app -. link client .-> server
  server -. dsh web Remote calls .-> plugin
  server -. HTTPS .-> pushrelay[push-relay]
  plugin -. upstream plugin API .-> dsh[(dsh)]
  website
```

- `protocol/` imports nothing of ours. `app/`, `plugin/` and `server/` import only `protocol/` from this repository.
- The app reaches the server only through link; the server reaches the plugin only through dsh web's API. No part
  imports another part's code across these lines.
- Only the server talks to dsh. Nothing on a device knows dsh exists.
- `push-relay/` and `website/` import nothing of ours.

## Layout

```
app/                  the DSH Shell app: one NSH app for every target
  ext/                nshm crates, only where TSX should not do the work
  <area>/             one folder per area of the app, named as in the glossary: conversation, spaces, tasks,
                      deliverables, bots, settings, pairing
server/               the server: one Rust binary, desktop and headless Linux alike
  src/<module>/       one module per duty: link host, device session, relay, dsh connection, event bridge, files,
                      push, install, local control, config
plugin/               the dsh plugin, published as an npm package carrying a dsh bundle
  src/<module>/       protocol entry, roster, rooms, members, tasks, decisions, deliverables, memory, delivery,
                      schedules, sync, agent tools
protocol/             the DSH protocol: proto sources beside a2a.proto, generating a TypeScript package and a Rust crate
push-relay/           the push relay: a small Rust service run by us
website/              dsh.xshell.app: Astro with Fumadocs, English at / and Chinese at /zh/
tests/                walkthroughs that cross parts: a real dsh, a fake model server, the plugin and the server
docs/                 GLOSSARY, ARCHITECTURE, design/, decisions/, specs/
```

- The repository is a Bun workspace (`app`, `plugin`, `protocol`, `website`) beside a Cargo workspace (`server`,
  `push-relay`, `protocol`). The root's `check`, `fix` and `test` cover both.
- `protocol/` is one folder with both a `package.json` and a `Cargo.toml`; generated code is never edited by hand and
  `check` fails when it is out of date.
- Folders inside each part are named after the glossary's terms. No `utils/`, `common/` or `shared/`: what two parts
  share is the protocol, and it lives in `protocol/`.
- The release version lives in `app/nsh.json`; the other manifests take it from there through `fix`.
- The supported dsh version is pinned once, in `plugin/package.json`; the server reads it at build time, and `check`
  fails when another copy differs.

## Seams

**dsh connection** (`server/`): how the server reaches dsh web
_Adapters_: hold (start `dsh --profile web --no-open` on the loopback), connect (an already running dsh web)

**Model** (`tests/`): what dsh calls for completions in tests
_Adapters_: DeepSeek, the fake model server that replies from a script

**Push provider** (`push-relay/`): where a notification goes
_Adapters_: Apple Push Notification service, Firebase Cloud Messaging

**Server connection** (`app/`): how the app reaches a server
_Adapters_: link client, an in-process fake for the app's own tests

## Status

What is settled, what is proposed and what is unverified is marked on each page of [design/](design/README.md). In
short: the five parts, the server in Rust, the plugin implementing the protocol and the protocol following A2A are
settled; the layout above is proposed in [0009](decisions/0009-one-repository-two-workspaces.md); several upstream
capabilities the plugin needs are verified only against documentation or without a model (see
[design/upstream.md](design/upstream.md)).
