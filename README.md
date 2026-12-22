# DSH Shell

English | [简体中文](README.zh.md)

![DSH Shell](docs/social-preview.png)

A personal agent for everyday people, on every device, built on DeepSeek Harness. Website: dsh.xshell.app. Written
with NSH, with UI from ui.xshell and cross-device connections through link.xshell.

DSH Shell is built on DeepSeek Harness and is not an official DeepSeek product.

## What it is

You talk to your SuperAgent. It answers, hands the work to a Bot (a professional role such as Researcher or Writer),
or opens a Space, a group room where a lead Bot runs a small team and you can step in at any time. You see who is
working, how far they have got and what came of it; you are asked only when a decision is yours. What they make for
you (documents, pages, sheets) is kept with every version.

Everything runs on your own computer or Linux server: you install DeepSeek Harness and the DSH Shell server there,
and the app on your phone, the web and other computers connects to it.

## Status

Design. This repository holds the design and the architecture; there is no code yet.

- [docs/design/](docs/design/README.md): the product, the interaction, the domain model, the protocol, the plugin and
  the server
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the five parts and the repository layout
- [docs/GLOSSARY.md](docs/GLOSSARY.md): what each term means
- [docs/decisions/](docs/decisions/): why the hard-to-undo choices were made

## Phase 1 goal

The desktop app, through its server, connects to `dsh web` on the same computer and completes one conversation with a
tool approval.

## Develop

```sh
make hooks   # format staged files on every commit, once per clone
make check   # check the formatting of Markdown and JSON
make fix     # format Markdown and JSON
```

## License

Apache-2.0. The App X Shell name and logo are not licensed under it; see [NOTICE](NOTICE).
