# DSH Shell

DSH Shell: a personal agent for everyday people on every device, built on DeepSeek Harness (dsh.xshell.app). Written with NSH, UI from appxshell/ui, connections through appxshell/link (link.xshell: the host on the computer that has dsh lets devices in through it, the app is its client).

Before changing anything, load the organization's skills: `bunx skills add appxshell/skills` (and `bunx skills add longbridge/nsh` for NSH work). They teach how to work at each stage. The rules (branches, commits, pull requests, languages, releases, names) are written only in [CONTRIBUTING](https://github.com/appxshell/.github/blob/main/CONTRIBUTING.md); this file adds only what is particular to this repository.

## Commands

Needs Bun 1.5 or later, Rust through rustup (`rust-toolchain.toml` picks the version) and the NSH CLI pinned by
`engines.nsh` in `package.json`. The Rust tests also need Node.js in PATH, 24.22.3 or later in the 24 line or 26.13.1
or later: dsh runs on nothing else.

- `bun install`: installs dependencies and turns on `.githooks/pre-commit`, which fixes lint and formats staged files on
  every commit. In a new clone run `bun run check` once first: it generates the NSH types that lint needs.
- `bun run check`: the gate (folders, imports between parts, version copies), generated protocol types, NSH, format,
  lint and types, rustfmt and Clippy. Reads only.
- `bun run fix`: copies the release version, regenerates the protocol's TypeScript, then fixes lint and formats.
- `bun run test`: the tests of every part, TypeScript and Rust. Those in `tests/` run the real dsh and upstream's scripted model,
  both from `node_modules`, in temporary folders; no key is needed.
- `nsh run app`: opens the app, which on a desktop can hold the host. It then goes on without its window: quit it from the
  menu bar or tray, or with Ctrl+Q or Cmd+Q. What its dsh reports is in `dsh.log` in the state folder. `cargo run -p dsh-shell -- run`: starts the host
  without a screen. Either connects to the dsh that is running with our plugin in it, or starts the `dsh` in PATH. With `pair` instead of `run`, beside it, it shows a
  pairing code to scan or paste in the app; `status` says what is missing. It uses our relay unless `run` is given
  `--no-relay`.
- The host brings the plugin: building `dsh-host` builds it with Bun, and the app then adds it to your dsh when you say so.
- `bun run --cwd plugin build`, then `dsh plugin --profile web add ./plugin`: puts the plugin into your own dsh. Your
  default Space is there from then on, in the project DSH Shell; a new session with a Bot's preset is another Space, which
  that Bot leads.

## Working here

- The plugin holds the SuperAgent and three Bots, each of which can lead a Space of the others, and implements the DSH
  protocol, which reads, speaks in a Space or to whoever does a task, stops tasks and answers decisions so far; the host connects to dsh, signing in through the plugin, and carries the
  protocol to paired devices over link; the app holds the host on a desktop, also with its window closed, leads through what dsh lacks there, or pairs with one elsewhere, shows spaces
  and tasks as they change, has the conversation in each Space, and puts decisions to the person. What M0 adds, and in
  which order, is in `docs/design/plan.md`. `docs/design/` is this repository's own kind of document, beside the
  ones CONTRIBUTING lists: the product, interaction, domain, protocol, plugin and host designs. Like the
  architecture, it is English only, and it marks each statement Decided, Proposed or Unverified.
- Code goes where `docs/ARCHITECTURE.md` `## Layout` says. Each folder is created with its first code; the gate fails
  on one that isn't listed there.
- It depends on appxshell/ui (components) and appxshell/link (`xshell-link-nsh` in the app, `xshell-link-rust` in the host). A
  need or a boundary question with link is raised with link, not solved here.

## Constraints

- Only the host talks to dsh, and only through dsh web's API on the loopback; nothing on a device knows dsh. Product
  logic goes in the dsh plugin, never in the host. What both of the host's programs need goes in `host/`; `cli/` has only
  what a terminal and systemd need, and `app/ext/host/` only what turns the library's calls into TSX's.
- Never fork or patch dsh; add capabilities only through dsh plugins.
- The DSH protocol uses A2A v1.0's types and state names; what A2A lacks is a DSH extension, never a renamed A2A type.

- DSH Shell is built on DeepSeek Harness and is not an official DeepSeek product; the README, the app, and its store listings say so.
- "App X Shell" and its logo are not licensed under Apache-2.0 (see `NOTICE`).

## Where to read

| Change                                              | Read first                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| What a term means                                   | [docs/GLOSSARY.md](docs/GLOSSARY.md)                                                                                     |
| Which part owns what, folders, dependencies, seams  | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                                                                             |
| What the product does, screens, flows               | [docs/design/product.md](docs/design/product.md), [interaction.md](docs/design/interaction.md)                           |
| Tasks, decisions, deliverables, spaces, Agent Cards | [docs/design/domain.md](docs/design/domain.md)                                                                           |
| The DSH protocol                                    | [docs/reference/protocol.md](docs/reference/protocol.md); what is to come: [design/protocol.md](docs/design/protocol.md) |
| How the host signs in to dsh                        | [docs/reference/sign-in.md](docs/reference/sign-in.md)                                                                   |
| The dsh plugin, or what upstream dsh provides       | [docs/design/plugin.md](docs/design/plugin.md), [upstream.md](docs/design/upstream.md)                                   |
| The host, or anything link touches                  | [docs/design/host.md](docs/design/host.md), [link.md](docs/design/link.md)                                               |
| Why a hard-to-undo choice was made                  | [docs/decisions/](docs/decisions/)                                                                                       |
