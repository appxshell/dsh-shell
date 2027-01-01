# DSH Shell

English | [简体中文](README.zh.md)

![DSH Shell](docs/social-preview.png)

A personal agent for everyday people, on every device, built on DeepSeek Harness. Website: dsh.xshell.app. Written
with NSH, with UI from ui.xshell and cross-device connections through link.xshell.

DSH Shell is built on DeepSeek Harness and is not an official DeepSeek product.

## What it is

You talk to your SuperAgent in your default Space. It answers, hands the work to a Bot (a professional role such as
Researcher or Writer), or opens another Space, where a lead Bot runs a small team and you can step in at any time. You
see who is working, how far they have got and what came of it; you are asked only when a decision is yours. What they
make for you (documents, pages, sheets) is kept with every version.

Everything runs on your own computer or Linux server: you install DeepSeek Harness and the DSH Shell server there,
and the app on your phone, the web and other computers connects to it.

## Status

Early development. The server finds the dsh that is running on your computer, or starts one, and stays connected to it.
The dsh plugin lets the server in and holds the SuperAgent in your default Space, which hands work to a Bot (the General
Bot, the Researcher or the Writer) and brings back the result, and a first other Space, where the General Bot leads the
other two. The app pairs with the server and shows your Spaces, your tasks and what waits for your decision, as they
change. You can't speak, decide or open a document in it yet: do that in dsh's own web interface.

- [docs/design/](docs/design/README.md): the product, the interaction, the domain model, the protocol, the plugin and
  the server
- [docs/reference/](docs/reference/README.md): the DSH protocol as it is now
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the five parts and the repository layout
- [docs/GLOSSARY.md](docs/GLOSSARY.md): what each term means
- [docs/decisions/](docs/decisions/): why the hard-to-undo choices were made

## Phase 1 goal

The desktop app, through its server, connects to `dsh web` on the same computer and completes one conversation with a
tool approval.

## Develop

```sh
bun install                      # dependencies, and the commit hook
bun run check                    # format, lint, types and the repository's own rules
bun run test                     # every part's tests
nsh run app                      # open the app
cargo run -p dsh-shell-server    # start the server; it finds or starts your dsh, and shows a code to scan or paste in the app
```

You need [Bun](https://bun.com) 1.5 or later, [Rust](https://rustup.rs) and the [NSH](https://nsh.dev) CLI; the versions
are in `package.json` and `rust-toolchain.toml`. The server's tests run a real dsh, which `bun install` brings and which
needs [Node.js](https://nodejs.org) 24.22.3 or later in the 24 line, or 26.13.1 or later.

## License

Apache-2.0. The App X Shell name and logo are not licensed under it; see [NOTICE](NOTICE).
