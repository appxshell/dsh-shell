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

Everything runs on your own computer or Linux server: you install DeepSeek Harness and DSH Shell there, and the
app on your phone, the web and other computers connects to it.

## Status

Early development. On a Mac, Windows or Linux desktop, the app finds the dsh that is running on your computer, or starts
one, and stays connected to it; `dsh-shell` does the same on a computer without a screen. The dsh plugin lets it in and holds the SuperAgent in your default Space, which hands work to a Bot (the General
Bot, the Researcher or the Writer) and brings back the result, and the other Spaces that you make. A Space takes a name and what it is for; a Bot leads it
and brings in others when it needs them, or you pick who is there and which folders on the computer they work in. You can change all of that later, and put a Space away once its matter is over. What you tell the SuperAgent for a Space, it passes on there word for word. The app on your phone pairs with that computer by a code it shows. Both show your Spaces, your tasks and what waits for your decision, as they
change, and in each Space you talk with its lead and answer what it asks. You can see what was done step by step, talk to the Bot that does a task, and stop it. Your agents remember what helps them work for you, and you read, correct and delete all of it. They do things at set times when you ask, such as the news every morning. What they hand you opens in the app, in every version: documents, sheets, pages and images. When
dsh, our plugin in it or a model key is missing, the app on a desktop leads you through it: you install DeepSeek Harness with a command that it
shows, and with your yes it does the rest. On a desktop the app goes on in the menu bar or tray when
you close its window, and asks before quitting stops work. It is tried on macOS and Linux only, what it does without its window on Linux
only.

- [docs/design/](docs/design/README.md): the product, the interaction, the domain model, the protocol, the plugin and
  the host
- [docs/reference/](docs/reference/README.md): the DSH protocol and the sign-in to dsh as they are now
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the five parts and the repository layout
- [docs/GLOSSARY.md](docs/GLOSSARY.md): what each term means
- [docs/decisions/](docs/decisions/): why the hard-to-undo choices were made

## Phase 1 goal

The desktop app connects to `dsh web` on the same computer and completes one conversation with a
tool approval.

## Develop

```sh
bun install                      # dependencies, and the commit hook
bun run check                    # format, lint, types and the repository's own rules
bun run test                     # every part's tests
nsh run app                      # open the app, which can find or start your dsh and let your devices in
cargo run -p dsh-shell -- run    # the same without a screen
cargo run -p dsh-shell -- pair   # beside it: show a code to scan or paste in the app
```

You need [Bun](https://bun.com) 1.5 or later, [Rust](https://rustup.rs) and the [NSH](https://nsh.dev) CLI; the versions
are in `package.json` and `rust-toolchain.toml`. The Rust tests run a real dsh, which `bun install` brings and which
needs [Node.js](https://nodejs.org) 24.22.3 or later in the 24 line, or 26.13.1 or later.

### On a computer without a screen

`dsh-shell install-service` makes `dsh-shell run` a systemd service of yours, with the options you give it. `dsh-shell
status` says whether everything works and what is missing, `dsh-shell pair` lets a device in, and `dsh-shell devices`
lists, renames and revokes them. There is no package yet: `cargo install --path cli` installs it.

## License

Apache-2.0. The App X Shell name and logo are not licensed under it; see [NOTICE](NOTICE).
