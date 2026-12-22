# Lessons from dsh-bot

[aningdev/dsh-bot](https://github.com/aningdev/dsh-bot) was an earlier attempt at a bot-shaped client for dsh. DSH
Shell keeps its rule of using only official dsh without changes, drops its way of having clients talk to dsh web
directly, and avoids its two problems: a scope that kept moving, and building layers that belong elsewhere.

## What it was

A desktop runner started the official `dsh web` (pinned at 0.2.2-rc.5). A Rust host started and stopped it and
registered itself as a system service; a bridge in the host connected out to a zero-knowledge relay of its own, and
devices came back through it with a Noise protocol of its own. Product capabilities were two dsh plugins, `bots` (the
Bot registry, a main Bot) and `tickets` (delegation, attention, sources). An NSH TSX client covered six targets.

The client wrote no protocol of its own: it injected `fetch` and `createWebSocket` into the official
`installConnection`; unary calls went to `POST /api/<endpoint>`, events through `ws /api/remote.mux`, and session state
used the official client model. Local authentication was `GET /connect?token=…` for a cookie.

| When       | What changed                                                                                |
| ---------- | ------------------------------------------------------------------------------------------- |
| 2026-11-21 | Where a device keeps its private key changed twice in one day                               |
| 2026-11-20 | Renamed dsh-bot; the goal widened to a personal agent on every device; 101 commits that day |
| 2026-11-13 | Gave up an all-in-one app (mail, tasks, notes) for a desktop Bot app                        |
| 2026-11-04 | Started under another name                                                                  |

## Kept

- **dsh web is the only backend**: no fork, no patches, capabilities only through plugins, upgrades a version bump.
- **A main Bot delegating through tickets**: each piece of work its own session, resumable, parallel, openable by a
  person. This is the SuperAgent-to-Bot lane.
- **The version written in three places and checked to agree** by `check`.
- **Pitfalls written down as docs and tests**: NSH's `fetch` sends the whole system cookie jar (once 57 stale cookies,
  and dsh answered 431), so set the `Cookie` header explicitly; dsh pings every 2 seconds and drops after two misses,
  while NSH's WebSocket stops reading after 8 queued frames; NSH builds disable the `Function` constructor, so the
  official SDK must be pre-bundled as static ESM; NSH has no `chmod` or keychain. These still matter where the server
  calls dsh web.
- **Engineering habits**: a glossary, decision records, test layers with budgets, end-to-end tests against a pinned
  real dsh.

## Not again

- **A moving scope**: from all-in-one to a desktop Bot app to a personal agent everywhere in three weeks, with
  acceptance items pushed back (sources, phone notifications).
- **Our own connection infrastructure**: relay, Noise handshake and bridge came to about 12,000 lines of Rust plus a
  JavaScript cryptography stack, and a public relay is a lasting burden. In the organization it belongs to link and
  Link Relay.
- **A domain model not checked against upstream**: the direction of Bots, tickets and attention was right and DSH Shell
  keeps it, but all storage and Remote methods were built by hand without first asking how much `subagent`, `team`,
  `goal` and `skill` already cover.
- **A heavy, engineering-shaped client**: about 55,000 lines built around sessions, working folders and split panes,
  with a copy of shadcn-nsh as its components.
- **Falling behind upstream**: it stayed at 0.2.2-rc.5 while upstream reached 0.3.0-rc.4.
