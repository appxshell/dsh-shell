# DSH Shell

DSH Shell: a personal agent for everyday people on every device, built on DeepSeek Harness (dsh.xshell.app). Written with NSH, UI from appxshell/ui, connections through appxshell/link (link.xshell: a DSH host service on the computer embeds it as the host, the phone app as a client).

Before changing anything, load the organization's skills: `bunx skills add appxshell/skills` (and `bunx skills add longbridge/nsh` for NSH work). They teach how to work at each stage. The rules (branches, commits, pull requests, languages, releases, names) are written only in [CONTRIBUTING](https://github.com/appxshell/.github/blob/main/CONTRIBUTING.md); this file adds only what is particular to this repository.

## Commands

Bun 1.5 or later (its formatter, set up in `bunfig.toml`). The repository holds only documents so far; when the first
code lands, the entry points move to `bun run check`, `bun run fix` and `bun run test` and this section lists them.

- `make hooks`: turns on `.githooks/pre-commit`, which formats staged files on every commit. Once per clone.
- `make check`: checks the formatting of Markdown and JSON. Reads only.
- `make fix`: formats Markdown and JSON in place.

## Working here

- The repository holds the design only. `docs/design/` is this repository's own kind of document, beside the ones
  CONTRIBUTING lists: the product, interaction, domain, protocol, plugin and server designs. Like the architecture, it
  is English only, and it marks each statement Decided, Proposed or Unverified.
- Code goes where `docs/ARCHITECTURE.md` `## Layout` says: `app/`, `server/`, `plugin/`, `protocol/`, `push-relay/`,
  `website/`, `tests/`. Each folder is created with its first code.
- It depends on appxshell/ui (components) and appxshell/link (`xshell-link` in the app, `link-core` in the server). A
  need or a boundary question with link is raised with link, not solved here.

## Constraints

- Only the server talks to dsh, and only through dsh web's API on the loopback; nothing on a device knows dsh. Product
  logic goes in the dsh plugin, never in the server.
- Never fork or patch dsh; add capabilities only through dsh plugins.
- The DSH protocol uses A2A v1.0's types and state names; what A2A lacks is a DSH extension, never a renamed A2A type.

- DSH Shell is built on DeepSeek Harness and is not an official DeepSeek product; the README, the app, and its store listings say so.
- "App X Shell" and its logo are not licensed under Apache-2.0 (see `NOTICE`).

## Where to read

| Change                                                     | Read first                                                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| What a term means                                          | [docs/GLOSSARY.md](docs/GLOSSARY.md)                                                           |
| Which part owns what, folders, dependencies, seams         | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                                                   |
| What the product does, screens, flows                      | [docs/design/product.md](docs/design/product.md), [interaction.md](docs/design/interaction.md) |
| Rooms, tasks, decisions, deliverables, spaces, Agent Cards | [docs/design/domain.md](docs/design/domain.md)                                                 |
| The DSH protocol                                           | [docs/design/protocol.md](docs/design/protocol.md)                                             |
| The dsh plugin, or what upstream dsh provides              | [docs/design/plugin.md](docs/design/plugin.md), [upstream.md](docs/design/upstream.md)         |
| The server, or anything link touches                       | [docs/design/server.md](docs/design/server.md), [link.md](docs/design/link.md)                 |
| Why a hard-to-undo choice was made                         | [docs/decisions/](docs/decisions/)                                                             |
