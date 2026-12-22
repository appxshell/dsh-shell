# 0003 The server is one Rust binary with link-core as host

2026-12-21. Accepted.

## Context

The server holds dsh web and is link's host, on desktops and headless Linux alike. link offers `link-core`, a pure
Rust library with no NSH.

## Decision

The server is one Rust binary. `link-core` is compiled in as the link host; there is no separate link program. The
server talks to dsh web over the loopback with HTTP and WebSocket clients of our own, covering only what it uses.

## Why

One small binary runs everywhere without NSH or Node.js, and the host and the dsh connection share one process.

## Turned down

- Node.js: not wanted on servers, and the organization runs JavaScript on Bun alone.
- A headless NSH process sharing TSX with the app: running NSH long on headless Linux is unproven.
