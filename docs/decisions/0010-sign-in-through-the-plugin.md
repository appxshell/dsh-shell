# 0010 The server signs in to a running dsh through our plugin

2026-12-24. Accepted. Changes how the server signs in, in [0004](0004-dsh-web-api.md).

## Context

0004 has the server sign in with the token in dsh's data folder. There is none: dsh makes its launch token anew on
every start and only prints it, and its folder keeps the key that signs its cookies. A person had to copy the address
dsh printed, again after every restart. Upstream lets a plugin register an authentication of its own, which is how its
desktop app signs in.

## Decision

While dsh runs with our plugin, a file in dsh's folder says where it answers and holds a secret made for that run. The
server reads the file, has dsh prove that it knows the secret, and then sends the secret with every request. When no
such dsh runs, the server starts one and uses the launch token it prints, which works before the plugin is installed.

## Why

Nothing is passed on by hand, and a restarted dsh is found again. The secret ends with the run, so a leftover file or
a backup of it opens nothing. The proof matters because dsh's usual port is always the same: after a crash, another
user's program could take it and be told everything the person says.

It protects against other users of the computer, web pages and other computers. It doesn't protect against programs
of the same user, the commands dsh's agents run among them: they can read this file, as they can already read the
cookie key and the model keys in dsh's `.credentials.yaml`.

## Turned down

- Signing a cookie with the key in dsh's folder: needs no plugin, but copies a private format of dsh's, and the
  address is still unknown.
- A lasting secret shared by the server and the plugin: has to be kept safe and replaced, for nothing gained.
- The system's keychain: differs on every system, isn't there on headless Linux, and doesn't keep out the same user's
  programs everywhere either.
