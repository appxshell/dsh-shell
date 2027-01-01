# dsh plugin

Our plugin goes into the user's own dsh, runs with it, and implements most of the [DSH protocol](protocol.md). This
design uses only upstream interfaces tried on the published build on 2026-12-21 or read in its source (see
[upstream.md](upstream.md#what-was-verified)). That the plugin implements the protocol is decided; the rest of this
page is proposed.

## Installing

- **One npm package** declaring a `dsh.bundle`, with a patch that adds our plugin rows to the user's dsh
  configuration. People can also install it with `dsh plugin add`.
- **The server installs it for you**: the first time it reaches dsh it checks that the plugin is present and at the
  right version; if not, it asks, and with your yes calls upstream's own `installBundle`, then restarts dsh.
- **Versions**: the plugin carries its DSH protocol version; the server checks it on connecting and says which side to
  upgrade.

## Modules

| Module         | Does                                                                                                                                                  | Built so far, in `plugin/src/`                                                      | Upstream it uses                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Protocol entry | Every protocol method and the `Sync` stream; numbers every change, for the server to resume from                                                      | `protocol/`: the methods that read, and `Sync` without numbers                      | The plugin's Remote methods                                                         |
| Records        | What the methods answer from, in memory and in dsh's storage; tells every change                                                                      | `records/`: spaces and tasks                                                        | `storageDomain`                                                                     |
| Roster         | The SuperAgent, and built-in and custom Bots; registers each as an upstream preset; builds its Agent Card                                             | `roster/`: the SuperAgent, three Bots and a space's lead, without cards             | `agentPresets.register`                                                             |
| Spaces         | The default Space and all others: workspaces, root sessions, Team mode, members the person adds, a new session when the default Space's topic changes | `spaces/`: makes the default Space, the one other kind of space there is, Team mode | `workspaceRegistry`, `sessionController`, `agentTeams`, `subagents.startActivation` |
| Tasks          | Records work between cards as A2A tasks and moves them with upstream events                                                                           | `tasks/`: work handed to a Bot, and the work of each lead                           | `agent/status`, `subagent/start` and `subagent/end`; the session's own events       |
| Decisions      | Turns questions and approvals into `Decision`s and passes your answer back                                                                            | `decisions/`: shows them; the answer still goes through dsh's own interface         | `user-questions/request`, `approval/request`                                        |
| Deliverables   | Copies a version on every `present` and builds the `Deliverable`                                                                                      | `deliverables/`                                                                     | The `deliverables/presented` session event                                          |
| Agent tools    | The tools below, for the SuperAgent and lead Bots                                                                                                     | `agent-tools/`: `dispatch_bot`                                                      | `tools.register`                                                                    |
| Sign-in        | Lets the server find this dsh and sign in to it ([how](server.md#how-the-server-reaches-dsh))                                                         | `sign-in/`                                                                          | `connection:authentication`, `webServer`                                            |
| Memory         | The three memories: into the system prompt each turn; tools to remember and forget                                                                    |                                                                                     | `systemPrompt.section`, `tools.register`                                            |
| Delivery       | Messages between spaces and the SuperAgent in spaces, with our own message source                                                                     |                                                                                     | agents' `followup` and `steer`; an extended message source                          |
| Schedules      | Schedules on the space's current root session                                                                                                         |                                                                                     | schedule                                                                            |

`index.ts` loads the parts that watch and serve: the roster, sign-in, the default Space and the protocol entry. The files
of `agent-tools/` and Team mode are loaded by dsh for the presets that name them, so each is built as a file of its own;
what they have to tell the rest of the plugin, they say as an event inside dsh.

## Where data lives

All business data stays in dsh; the server keeps none.

- **Upstream session logs**: every space's messages and the members' work, kept by upstream.
- **Plugin storage**: upstream's key-value tables. Built: spaces and tasks, as the protocol's own messages in proto JSON;
  a deliverable is an artifact of the task it came from, so there is no table of them. To come: Bots (persona,
  specialties, tools, skills, version) and sync (sequence and recent changes).
- **Files**: a copy of every deliverable version under `dsh-shell/deliverables` in dsh's folder, by deliverable and
  version. The default Space works in `dsh-shell/spaces/default` there. Memory is files too (below).

## Key flows

1. **Create a space**: a workspace of dsh for this space alone, with its folders, or one empty folder of its own when it
   has none; in it a root session with the lead Bot's preset, Team mode on; the space recorded, a space change pushed.
   No lead chosen means the General Bot. Built so far: one kind of space with a fixed lead and members. Every root
   session on the preset `dsh-shell-space` is one from its first turn, is recorded then, and has Team mode on. The
   default Space isn't created by anyone (built): once dsh has started, the plugin makes a workspace with an empty folder
   and a session on the SuperAgent's preset, unless they are there. Every root session on the preset
   `dsh-shell-superagent` is in it.
2. **You speak in a space**: the message goes into the root session with its source; the lead Bot's reply becomes an
   A2A message to every app, attributed to the lead Bot. A mention of a member is passed to that member.
3. **A task opens**: the lead Bot opens a task with the `task` tool when it takes on real work and names it for you;
   if it dispatches a member, raises a decision or hands over a deliverable without one, the plugin opens it. Progress
   comes from members starting and finishing and from what the lead writes with `task`. Built: what the plugin opens, one
   task for all of it, which ends when the lead has nothing more to do, no member works and nothing waits for you.
4. **A member is added**: by you or the lead Bot; the plugin dispatches a subagent from that Bot's preset for the lead,
   named after the Bot, and gives it the space's skills and MCP servers. Built so far: the lead starts its members
   itself, with upstream's subagent tool, each once, and sends them messages after that.
5. **The SuperAgent hands work to a Bot** (built): with `dispatch_bot` it picks a Bot from the roster (or the one you
   named) and writes the whole request, because a Bot doesn't see the space; the plugin dispatches a subagent from its
   preset under the default Space's root session and opens a task. You and the SuperAgent can go on talking. When the
   subagent ends, for whatever reason, the task ends with it (completed, failed, canceled or rejected) and the
   SuperAgent gets the result as a message of ours, which starts its turn. When dsh stops while a Bot works, the result
   is lost and the task fails (flow 10).
6. **Across spaces**: the SuperAgent or a lead Bot uses `send_to_space`; the plugin posts into the other root session
   with a source naming the space and sender; the other lead's reply comes back the same way.
7. **Decisions**: when the SuperAgent or a lead Bot asks you with upstream's question tool, or an action needs
   approval, the plugin moves the task to Needs you, creates a `Decision` and triggers a notification; your answer goes
   back upstream and the task returns to working. Upstream auto-rejects members' approvals, so members can only pass
   questions to the lead Bot. Built, but for the notification and answering through the protocol: whoever answers in dsh's
   own interface moves the task on.
8. **Deliverables**: the plugin heeds `present` only in the spaces' root sessions; what members make, the lead Bot hands
   over again. It copies the file as a new version, builds the `Deliverable`, and posts "new deliverable" in the space
   by its report level, always in the default Space. Built, but for the post in the space. The same path handed over
   again in the same space is a new version.
9. **The default Space goes on**: when the context nears full, upstream's compaction sums it up inside the same session.
   Only when the topic changes does the plugin start a new root session, with a summary and the SuperAgent's memory, and
   add it to the default Space; you still see one space. Schedules move to the new session.
10. **Start and recovery**: on load, the plugin re-registers every Bot preset from storage; the tasks under way
    when dsh stopped have failed (built); when the server reconnects, sync resumes from the server's last sequence.

## Agent tools

| Tool                 | For                   | Does                                                                      |
| -------------------- | --------------------- | ------------------------------------------------------------------------- |
| `dispatch_bot`       | SuperAgent            | Hands work to a Bot chosen from the roster or named by you; opens a task  |
| `send_to_space`      | SuperAgent, lead Bots | Posts in another space                                                    |
| `task`               | SuperAgent, lead Bots | Opens a task, renames it, reports progress, ends it                       |
| `remember`, `forget` | SuperAgent, every Bot | Writes to or deletes from its own memory; the lead Bot writes space notes |
| `roster_lookup`      | SuperAgent, lead Bots | Finds who in the roster is good at what                                   |
| `draft_bot`          | SuperAgent            | Drafts a new Bot from your words, saved only once you confirm             |

Upstream's own tools are used as they are: `present` for deliverables, upstream's question tool for asking you, and the
subagent tool, messages and task board for the work inside a space. Upstream's subagent tool can take an allowlist of
presets, but a roster change would need a configuration reload, so the SuperAgent uses our `dispatch_bot`.

## How a Bot's preset is made

- Every agent of ours has only its own instructions as its system prompt (upstream's persona, `complete`), because dsh
  otherwise adds what a coding agent needs to know about dsh. It also has the time and upstream's compaction.
- Our tools come with the plugin for leading, a row in every preset and a file of our package given by its
  address.
- Each Bot is an upstream preset made of upstream plugin rows: persona (what it covers, how it works), tool allowlist,
  skills, connectors.
- A Bot's instructions say what its field is. How to lead, and how to be handed work, is said apart from that.
- **Leading is a plugin of ours in every Bot's preset** (decided 2027-01-01, [why](domain.md#presets-bots-and-capabilities)).
  In a space's root session it gives that one agent the instructions for leading, our tools, Team mode, and upstream's for
  asking you, for `present` and for starting members; in a subagent it gives only how to work for a lead. Upstream can
  register tools and instructions for one agent. The SuperAgent, leading the default Space, gets `dispatch_bot` in place of Team
  mode and members. That it happens before the first turn is unverified. Built so far:
  the lead of the one kind of space has a preset of its own, `dsh-shell-space`, which goes.
- Our tools are only for who leads, the SuperAgent included; members use only upstream's.
- A lead is told its members, both in the instructions and as the only presets its subagent tool takes. Upstream's
  notes on Team and on subagents don't reach our agents, whose instructions are the whole system prompt, so the lead's
  say how to use the task board.
- A space adds capabilities: the skills, MCP servers and connectors in its settings, its folders (connected GitHub
  repositories included) and its permission tier are given to the lead Bot and every member when they start; the
  Bot's preset itself isn't changed. The plugin composes a "Bot plus this space" preset (the Bot's rows, the space's
  skill rows and MCP rows, an upstream MCP server being one plugin row), registers it at run time, and starts the member
  with it. Run-time registration is verified; whether members can use MCP rows in such a preset is verified in M0.

## Memory

- All three memories are Markdown files under `dsh-shell/memory` in dsh's folder: one for the SuperAgent, one per Bot,
  one per space's notes. People can read them; viewing, editing and deleting in settings edit these files.
- Each turn, the plugin puts the right memory into the system prompt by the session's card: the SuperAgent's in the
  default Space, a Bot's own for that Bot, the lead Bot's and the space notes in every other space's root session.
- Writes go only through `remember`; the plugin checks length and, as decided, keeps details such as health and money
  out of the SuperAgent's memory.

## Permission tiers

The tiered approvals from [interaction.md](interaction.md#tasks) map onto upstream permission presets, each a pairing
of sandbox mode and approval policy:

| Tier        | Upstream pairing                         | Meaning                                                                              |
| ----------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| Read only   | Read only, ask before any change         | Reads files and changes nothing                                                      |
| Ask me      | Workspace write, ask each time (default) | Works in its own folders; asks before every risky action                             |
| Auto review | Workspace write, automatic review        | Upstream's automatic review decides and asks only when unsure; experimental upstream |
| Full access | Full access, never ask                   | Never asks; for spaces you trust                                                     |

## Testing

- Unit tests in upstream's plugin style.
- End-to-end tests against a fake model server that replies and calls tools from a script, so creating a space,
  dispatching members, raising decisions and handing over deliverables run without a DeepSeek key. The capabilities left
  unverified upstream are covered the same way.

## Open questions

1. **Package name**: which npm scope and name.
2. **The official desktop app's configuration**: which profile it uses, so the plugin installs there; tested on the
   desktop app.
3. **Who opens tasks**: the plugin does for now, when a member is dispatched, a decision raised or a deliverable handed
   over, titled with what you said. Whether the lead Bot should also open and name them with `task` waits for real runs.
