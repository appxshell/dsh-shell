# DSH Shell

DSH Shell: a native client for every platform, built on DeepSeek Harness's web API (dsh.xshell.app). Written with NSH, UI from appxshell/ui, connections through appxshell/link (link.xshell: a DSH host service on the computer embeds it as the host, the phone app as a client).

Before changing anything, load the organization's skills: `bunx skills add appxshell/skills` (and `bunx skills add longbridge/nsh` for NSH work). They teach how to work at each stage. The rules (branches, commits, pull requests, languages, releases, names) are written only in [CONTRIBUTING](https://github.com/appxshell/.github/blob/main/CONTRIBUTING.md); this file adds only what is particular to this repository.

## Commands

Bun 1.5 or later (its formatter, set up in `bunfig.toml`). The repository holds only documents so far; when the first
code lands, the entry points move to `bun run check`, `bun run fix` and `bun run test` and this section lists them.

- `make hooks`: turns on `.githooks/pre-commit`, which formats staged files on every commit. Once per clone.
- `make check`: checks the formatting of Markdown and JSON. Reads only.
- `make fix`: formats Markdown and JSON in place.

## Working here

## Constraints

- DSH Shell is built on DeepSeek Harness and is not an official DeepSeek product; the README, the app, and its store listings say so.
- "App X Shell" and its logo are not licensed under Apache-2.0 (see `NOTICE`).

## Where to read

- [README.md](README.md)
