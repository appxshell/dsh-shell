# Plan

Proposed. The milestones of this product live in this repository; the organization's roadmap is in
appxshell/xshell.app.

## M0

M0 proves two things. Technically, the host runs a conversation through dsh web's API, and the same library runs on
headless Linux. As a product, person → SuperAgent → Bot in the default Space and one space led by a
lead Bot each work end to end on the desktop. The phone and web parts of the roadmap's stage 0 wait for link's first
release.

1. **Repository skeleton**: the NSH app from ui.xshell's app template; the host as a Rust library and `dsh-shell` as the program around it; the dsh
   plugin as its own package; `check` and `test` per the organization's skills; CI with Rust (the host and link's
   client both need it).
2. **Latest upstream**: pinned to the latest dsh at the time; `check` verifies every copy of the pin agrees.
3. **Host skeleton**: a Rust library holding dsh web and link (`xshell-link-rust` compiled in), starting the user's dsh web
   (`--no-open`, loopback only) or connecting to a running one, and through its API creating a session, sending
   messages, receiving events, and handling approvals and questions; checking account sign-in and session reuse on the
   way, and the SDK for whatever the web API lacks.
4. **The desktop app holds the host**: install steps when dsh is missing, an API key on first use; closing the window
   closes only the interface, quitting from the menu bar or tray stops it
   ([how](../specs/2027-01-01-host-in-the-app.md)). Built: the app holds the host, leads through installing dsh, adding our
   plugin and a model key ([how](host.md#setting-up-dsh)), lets a phone in, and behaves as a desktop app: menu bar or tray, a
   question before quitting stops work, opening at login, and the dsh of a host that was killed is taken over. Left: a path
   of dsh in the settings, and by hand, a real key and the steps on macOS and Windows.
5. **Upstream capabilities**: the dsh plugin's skeleton with the SuperAgent and one space (a Team-mode root session, a
   lead Bot and two members); verify that the plugin dispatches members you pick, @-mentions work, task board progress
   is readable, a member's question reaches Needs you through the lead Bot, the plugin carries messages between two
   spaces, extra folders attach, a space adds MCP servers and skills to its members, and files the lead Bot presents
   become deliverable versions.
6. **The smallest protocol**: spaces, the default one included, tasks, decisions and deliverables, implemented by the
   plugin and carried by the host over link, with one protocol description generating the Rust and TSX types; tasks,
   messages, artifacts, task states and the two events follow A2A v1.0; an open A2A interface comes later. Built:
   reading, following changes, speaking in a space, answering a decision and opening a deliverable, from the plugin to the app over link
   ([reference](../reference/protocol.md)).
7. **Interface**: the default Space, other spaces, tasks, decisions and deliverables (documents and pages previewable),
   with ui.xshell components; no reasoning or subagent process.
8. **Headless Linux once**: the same host on headless Linux with an API key, reached from the desktop app over
   link, one conversation. Built: `dsh-shell` and its systemd service. Packages and account sign-in in M1.
9. **Automated tests**: the host with a real dsh web and upstream's mock model, running one dispatch from step 5; the
   desktop walked by hand with screenshots; phone and web once link ships.

Built since: every Bot leads spaces and works in them on one preset ([domain](domain.md#presets-bots-and-capabilities)),
and the SuperAgent hands out work with upstream's `subagent` ([why](plugin.md#agent-tools)). The app has the navigation that was decided, on a phone and on a desktop, and leads from its first start to the
first thing that is asked ([what of it](interaction.md#what-is-built)). You open a
space, read what was said in it and speak to its lead, whose answer shows as it comes, and answer what it asks, there or
on the list of tasks. What was handed over opens in every version, with a preview, and can be saved or sent back for changes
([what of the screens is there](interaction.md#what-is-built)).

Spaces write to each other with `send_to_space` ([how](plugin.md#messages-between-spaces)), and a space has MCP servers and
skills of its own ([how](plugin.md#what-a-space-adds)).

You open a task to its story, talk to the Bot that does it and stop it, and see every step that a lead took
([what of it](interaction.md#task-details-and-activity)).

Agents remember: the SuperAgent you, each Bot its role, each space its matter ([how](plugin.md#memory)). You read, correct and
delete all of it in the app.

Spaces do things at set times: you set them up in the app or ask for them, and change, pause or delete them
([how](plugin.md#schedules)).

In the app you make a space with a name and what it is for, and the lead, members and folders you pick if you want to
([how](plugin.md#key-flows)).

In its settings you change a space that is there, its name, its members and its folders, and put it away and take it out again. What you tell
the SuperAgent for a space reaches its lead as your word ([how](plugin.md#messages-between-spaces)).

Left of M0: @-mentions (step 5); and the walks by hand
in steps 4 and 9, with a real model, on macOS and Windows.

After M0, and after memory and schedules: custom Bots with `roster_lookup` and `draft_bot` ([tools](plugin.md#agent-tools)).

Dependencies: steps 1 and 7 wait for ui.xshell's app template and first components; steps 3 to 6, 8 and 9 don't.

## Searching what was said, after M0

Proposed (2026-12-26). dsh 0.4 searches the text of all sessions, Chinese included. Two things can use it: a search in
the app over all spaces, and a tool with which the SuperAgent finds what was said earlier.

## Pairing a phone, with the first phone build

Built: the app scans or pastes the [pairing code](link.md#pairing-a-device). Left, by hand, on an iPhone and on Android
phones of several makers: allow the camera, scan, and see the host; refuse the camera, and paste instead.

## Notifications, right after M0

Decided (2026-12-21): before the first release. Set up the push relay and Apple and Google push credentials; phones
give their push token to the host over link; the host sends content-free notifications when something needs you;
opening one fetches the details over link.

- People who run their own Link Relay still use our push relay, because push credentials can only be ours. DSH's
  documentation says so; link's says only that link doesn't do notifications.
- The push relay and Link Relay share one machine and its operations, with separate code: the push relay is DSH's and
  holds DSH's credentials; Link Relay stays app-agnostic.
- The host can't push directly: Apple's and Google's credentials belong to the whole app, so putting them in every
  user's host would publish them. While the app is open, notices arrive over link. Android's UnifiedPush can be self
  hosted but is hard to set up, and iOS has no equivalent.

## Risks

The two largest are the bar for everyday people (a computer that stays on and an API key) and the safety of
autonomous work, then upstream's fast-changing interfaces.

| Risk                                   | Effect                                                                                                                                                    | Response                                                                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The bar for running a host             | Install dsh, get a DeepSeek API key, keep the host's machine on                                                                                           | One install command when dsh is missing, a guided key; a Linux server or Docker for always-on; "your data stays on your computer" as the promise              |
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
