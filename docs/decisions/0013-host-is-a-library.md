# 0013 The host is a library, in the desktop app and in a command line program

2027-01-01. Accepted. Supersedes the one server program of [0002](0002-app-and-server.md) and
[0003](0003-server-in-rust.md). That only one part talks to dsh, and that it is written in Rust, stays.

## Context

The server was a program of its own because only Rust could play link's host, and because desktops and headless Linux
should run the same thing. Since then link's NSH package can be a host too, and the plugin has taken all product logic
([0005](0005-plugin-implements-protocol.md)). What is left finds, starts and signs in to dsh, and passes calls on. For
that, a person's own computer ran a second program, and the app on it had to pair with it like a stranger's phone.

## Decision

What the server did becomes a Rust library, `dsh-host`. Two programs hold it:

- **The desktop app**, in its own process. It starts dsh or connects to it, and lets other devices in over link.
- **`dsh-shell`**, a small command line program for computers without a screen, run by systemd.

The app uses the host in its own process directly, without link and without pairing. On phones the app has no host.

## Why

On a desktop there is one program to install, update and quit, and the app works as soon as it is opened. Both programs
behave alike because all behaviour is in the library.

The price:

- Quitting the app, updating it or a crash takes the computer offline for the phone. The app therefore stays in the menu
  bar or tray when its window closes, and asks before quitting while tasks run.
- The app starts programs, so it can't be in a sandbox, nor in the Mac App Store.

## Turned down

- NSH on headless Linux: its Linux host needs a graphical session, its headless mode is for tests, and its terminal mode
  needs a terminal that stays open.
- The host's logic in TSX on link's `LinkHost`: headless Linux would need it again in Rust.
- link inside the dsh plugin: a native module for each system in dsh's Node.js, and when dsh is down nothing is left to
  tell a phone so.
- The server as it was: two programs on a desktop for nothing a person notices but the pairing.
