# Plan

Proposed. The milestones of this product live in this repository; the organization's roadmap is in
appxshell/xshell.app.

## M0

M0 proves two things. Technically, the server, as its own process, runs a conversation through dsh web's API, and the
same program runs on headless Linux. As a product, person → SuperAgent → Bot in the default Space and one space led by a
lead Bot each work end to end on the desktop. The phone and web parts of the roadmap's stage 0 wait for link's first
release.

1. **Repository skeleton**: the NSH app from ui.xshell's app template; the server as its own Rust program; the dsh
   plugin as its own package; `check` and `test` per the organization's skills; CI with Rust (the server and link's
   client both need it).
2. **Latest upstream**: pinned to the latest dsh at the time; `check` verifies every copy of the pin agrees.
3. **Server skeleton**: a Rust process holding dsh web and link (`link-core` compiled in), starting the user's dsh web
   (`--no-open`, loopback only) or connecting to a running one, and through its API creating a session, sending
   messages, receiving events, and handling approvals and questions; checking account sign-in and session reuse on the
   way, and the SDK for whatever the web API lacks.
4. **The desktop app starts the server**: install steps when dsh is missing, an API key on first use; the server runs in
   the background, closing the window closes only the interface, quitting from the menu bar or tray stops it.
5. **Upstream capabilities**: the dsh plugin's skeleton with the SuperAgent and one space (a Team-mode root session, a
   lead Bot and two members); verify that the plugin dispatches members you pick, @-mentions work, task board progress
   is readable, a member's question reaches Needs you through the lead Bot, the plugin carries messages between two
   spaces, extra folders attach, a space adds MCP servers and skills to its members, and files the lead Bot presents
   become deliverable versions.
6. **The smallest protocol**: spaces, the default one included, tasks, decisions and deliverables, implemented by the
   plugin and carried by the server over link, with one protocol description generating the Rust and TSX types; tasks,
   messages, artifacts, task states and the two events follow A2A v1.0; an open A2A interface comes later. Built: the
   part that reads and follows changes, up to the server ([reference](../reference/protocol.md)). Left: carrying it over
   link to the app, answering a decision, speaking in a space, and opening a file.
7. **Interface**: the default Space, other spaces, tasks, decisions and deliverables (documents and pages previewable),
   with ui.xshell components; no reasoning or subagent process.
8. **Headless Linux once**: the same server on headless Linux with an API key, reached from the desktop app over SSH
   port forwarding, one conversation; packages, the systemd service and account sign-in in M1.
9. **Automated tests**: the server with a real dsh web and upstream's mock model, running one dispatch from step 5; the
   desktop walked by hand with screenshots; phone and web once link ships.

Dependencies: steps 1 and 7 wait for ui.xshell's app template and first components; steps 3 to 6, 8 and 9 don't.

## Searching what was said, after M0

Proposed (2026-12-26). dsh 0.4 searches the text of all sessions, Chinese included. Two things can use it: a search in
the app over all spaces, and a tool with which the SuperAgent finds what was said earlier.

## Pairing a phone, with the first phone build

Scanning a QR code opens DSH Shell only when DSH has a site that names the app
([link.md](link.md#pairing-a-device)). What it takes, beside link's own release:

1. An Apple developer account and the Android signing key, whose identities the site's verification files name.
2. The pairing page, `https://dsh.xshell.app/pair`, and the two verification files in `website/`, published.
3. The site in `app/nsh.json`'s `"links"`, Associated Domains in the iPhone build's provisioning profile, and the page's
   address in the server.
4. By hand, on an iPhone and on Android phones of several makers: scan, agree, and see the server; scan without the app
   installed; open a link and decline.

The short code waits for link's M1.

## Notifications, right after M0

Decided (2026-12-21): before the first release. Set up the push relay and Apple and Google push credentials; phones
give their push token to the server over link; the server sends content-free notifications when something needs you;
opening one fetches the details over link.

- People who run their own Link Relay still use our push relay, because push credentials can only be ours. DSH's
  documentation says so; link's says only that link doesn't do notifications.
- The push relay and Link Relay share one machine and its operations, with separate code: the push relay is DSH's and
  holds DSH's credentials; Link Relay stays app-agnostic.
- The server can't push directly: Apple's and Google's credentials belong to the whole app, so putting them in every
  user's server would publish them. While the app is open, notices arrive over link. Android's UnifiedPush can be self
  hosted but is hard to set up, and iOS has no equivalent.

## Risks

The two largest are the bar for everyday people (a computer that stays on and an API key) and the safety of
autonomous work, then upstream's fast-changing interfaces.

| Risk                                   | Effect                                                                                                                                                    | Response                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The bar for running a server           | Install dsh, get a DeepSeek API key, keep the server's machine on                                                                                         | One install command when dsh is missing, a guided key; a Linux server or Docker for always-on; "your data stays on your computer" as the promise              |
| Safety of autonomous work              | The process is hidden, Bots call each other, any plugin can be installed                                                                                  | Sensitive actions always become decisions; an activity log per task; plugins say what they can touch before install                                           |
| Upstream primitives                    | Subagents can't ask the person and are auto-rejected for approvals; Team members share one folder and messages stay in one tree; all in developer preview | Decisions only from root sessions; the plugin carries messages between spaces; M0 checks progress and state are readable; ask upstream before writing our own |
| The SuperAgent judges wrong            | Picks the wrong Bot, or doesn't ask when it should                                                                                                        | Task cards say which Bot is on it; one sentence to the SuperAgent reassigns                                                                                   |
| Calendar and mail Bots lack connectors | Upstream connectors cover Feishu, DingTalk, WeCom, Notion, Linear, Tencent Docs and others; no Gmail or Google Calendar                                   | Start with what upstream has; other mail and calendars later                                                                                                  |
| dsh in developer preview               | 0.2.2-rc.5 to 0.4.0-rc.1 in under six weeks                                                                                                               | Always follow the latest; pin and check the version; CI runs end to end with a real dsh and upstream's mock model                                             |
| Undocumented interface behaviour       | dsh web's API is the official interface's own, changes between versions, and needs a Rust client of our own                                               | Write only what is used, pin, add contract tests, keep the SDK as a fallback; ask upstream for what is missing                                                |
| Trademark                              | Upstream allows the "DSH" name but forbids implying official endorsement                                                                                  | Say everywhere that it is built on DeepSeek Harness and not an official DeepSeek product; use no official assets                                              |
| Scope creep                            | The earlier prototype changed shape three times in three weeks; mature products tempt doing everything                                                    | Each milestone accepts only its list; new ideas go to open questions first                                                                                    |

Model calls use the user's own DeepSeek API key, under DeepSeek's API terms; the key is only in dsh's credential store.
Upstream code is MIT and ours Apache-2.0; ported code keeps upstream's copyright notice.
