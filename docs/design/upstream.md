# Upstream

What dsh already provides, what the plugin adds, and what was checked against a running dsh. Compared with
[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) at 0.3.0-rc.4 (master on
2026-12-17), and again at 0.4.0-alpha.3 and at 0.4.0-rc.1, which has the same code (2026-12-26): team, subagent,
presets, schedule, approval and sandbox. At 0.4.1-alpha.1 (2026-12-31) only what the plugin and the host use was
checked, by their tests. At 0.4.1-alpha.2 (2027-01-02) the changes since 0.4.0-rc.1 were read and what the plugin is to use
next was tried. Most of the domain model sits directly on upstream; three places are ours to add.

## What maps directly

Decided.

- **A space that a Bot leads is a Team-mode root session.** Upstream Team is a root session and all its subagents
  sharing one persistent task board: items with dependencies, claiming, completion and release, versioned so edits don't
  overwrite each other. The lead Bot is the root session's preset; member Bots are resumable subagents started from
  their own presets, named after the Bot, messaging each other by name.
- **@-mentioning a Bot is native.** Upstream lets the interface message a subagent directly, and subagents know that
  other user messages come from the person watching.
- **A space's folders are those of a workspace.** Since 0.4 a dsh workspace owns an ordered list of folders: sessions
  start in the first, and dsh lets the session, and the subagents under it, write in the others as well, tells the
  model about them, and does so again whenever a session loads. Each space gets a workspace of its own, and its root
  session is created in it (proposed 2026-12-26; before, the plugin was to grant the folders itself).
- **Schedules target only non-delegated sessions.** Upstream schedules target root sessions, never subagents, so
  schedules belong to a space, never to a Bot in it.
- **Event triggers exist.** A schedule's source lets a plugin post into the schedule's session when something happens
  (new mail), which is how "sort mail as it arrives" works.
- **A Bot is an upstream agent preset.** A preset declares tools, instructions and skills and can carry a persona; a
  new preset is a bundle patch installed through plugin management, which is how upstream's own creation mode makes
  presets.
- **Goals and deliverables.** A space or long-running work can use a goal (active, paused, blocked, done); results can
  use deliverables (files the model declares as delivered, and files changed in a turn).
- **Deliverables are `present` and document rendering.** Upstream `present` lets a session declare files as final,
  recording path and description, not copying content; files a subagent makes must be declared again by its parent,
  which matches "only the SuperAgent or a lead Bot hands over". Office previews and conversion come from upstream's
  document package. Per-turn change tracking exists too, but is for engineering and not shown as deliverables. Versions
  are ours: the plugin copies on handover.

## Three places we add

Decided.

1. **Decisions come only from root sessions.** Upstream auto-rejects approvals for subagents and doesn't let them ask
   the person; they write the question into their result for their parent. So only a space's lead raises decisions, the
   SuperAgent in the default one; member Bots pass what needs you to the lead Bot.
2. **Across spaces, and the SuperAgent in a space, go through the plugin.** Upstream Team messages travel inside one
   session tree, and every space is a tree of its own. @-mentioning a space, the SuperAgent representing you in a space
   and reporting it in the default one are all the plugin relaying and reading between sessions.
3. **Narrowing by repository or account isn't built in.** A subagent's permissions are fixed at start and can't grow,
   and folders follow the space; both are native. "Only repository A" or "use the work account" isn't: either derive a
   preset for the instance or split connector configuration by space. M0 narrows only by folder.

## Worth knowing

- `workspaceRegistry.archiveSession` with `stopActivity` stops a session and its subagents, and no turn starts in it until
  `unarchiveSession`. Both outlast a restart and have events.
- A session stays in the folder that it began in when its workspace gets other folders, and may go on writing there; only
  `workingDirectory.set` moves it.
- Updating the task board doesn't wake members; the lead Bot sends a message when it assigns work, written into its
  preset's instructions.
- A member that stops or fails doesn't release what it holds; the lead Bot takes it back.
- Each session tree has a concurrency limit (8 active subagents, depth 1), so a space shouldn't have many Bots working
  at once.
- Team mode is switched per root session; the plugin switches it on when it creates a space for a lead Bot.
- Upstream has no long-term memory plugin; all three memories are ours.
- The Team mode switch in dsh's own interface is also what new sessions start with (0.4), so the presets of our spaces
  set it themselves: off in the default one, on in every other.
- `workspace/create` gives back the workspace that is there when one already starts in that folder. For a second space
  on one main folder, the plugin creates the workspace on another folder and then sets its list (tried 2026-12-26).
- Whatever a space's folders are, dsh lets every agent write in the system's folder for temporary files.
- A space's extra folders give no `AGENTS.md` and no skills, only the main folder does; on Windows, sandboxed commands
  can't write in them, only the file tools can; one folder of several can't be read only. (From docs.)
- Every space shows as a project in dsh's own interface, and deleting it there takes the space's extra folders away.
- dsh searches the text of all sessions, Chinese included (0.4): `ctx.sessionSearch` for the plugin,
  `session/searchStream` for a client. Upstream's own search tools for agents see one workspace only, which for a space
  is the space. (From source.)
- A session can be deleted for good, with the sessions of its subagents: by a plugin (0.4), and since 0.4.1 by a person in
  dsh's own interface, through a Remote method. Plugins hear `workspace/session-deleted`, and the session's schedules go with
  it. (From source.)
- dsh says when an agent starts and stops waiting for an approval or an answer: `agent/paused` and `agent/resumed`
  (0.4, from source).
- A new session starts in upstream's Agent Mode (0.4.1): the model has one tool, `run_code`, and calls the others from
  the program it writes. Our presets bring `dsh-tool-registry-native`, with which the model calls each tool itself, so
  Spaces and Bots don't change.
- Web search uses DeepSeek's own search by default (0.4.1). It is billed for each search, 5 CNY for 1,000, apart from the
  model's tokens. The Researcher and the General Bot search, so setting up dsh has to say so. (From docs.)
- An answerer of questions or approvals passes the request on with `next()`. In dsh web that waits for as long as the
  request is open, and fails when dsh stops. An answerer that has answered itself still has to catch that failure, or dsh
  reports a fatal error as it stops. (Tried 2027-01-02.)
- When our answer to a timed question comes first, dsh withdraws the question from the others. For an approval it doesn't,
  so the card in dsh's own interface may stay until the tool call is over. (From source; not seen in a browser.)
- Presets of ours use `complete` for the instructions, which drops every other section of the system prompt: the notes of
  MCP servers, on Team and on schedules too. Only context marked required still reaches the agent.
- An MCP server's tools run without an approval, in every permission preset, and dsh drops what the server says of them
  (`readOnlyHint` and the like). `tools/pre-execute` can turn a call into an approval; one that a subagent asks for is
  always rejected. (From source, and `tests/contents.rs`.)
- `ctx.loader.import` loads another plugin of dsh's as its presets do, and `unwrapExports` gives what `ctx.use` takes. Awaiting
  the fiber that `ctx.use` returns gives the plugin's service, or throws what stopped it.
- `mcpClientHost.probe` tries a server without giving it to anyone. It leaves secrets out of what it says went wrong.
- `subagent/start` and `subagent/end` don't say what the work is called, nor what went wrong in it. The name is the child
  session's `subagent` projection, the error is in the last `turn/end` of its log.
- That a member has ended is put to its lead before `subagent/end` is told, so a lead never looks idle in between.
- A subagent that is started with `delivery: "caller"` is in its parent's list, and its parent isn't told when it ends. That holds
  for the run, so nothing may be sent to it before that has ended: its result would reach nobody.
- dsh confines where agents write to the folders of their workspace, but not where they read: `read`, `glob` and `grep` open
  anything that the person can, without asking.
- dsh reads the names of a Remote method's parameters from its source, and can't from what Bun makes of a method with
  a decorator. The plugin applies upstream's `Remote` to its methods by hand (`plugin/src/protocol/`).
- 0.4 rewrites dsh's files on workspaces and schedules at its first start, and 0.3 can't read them afterwards.
- Upstream has an experimental LiveShare that shares a session with outside people, whose requests run on the owner's
  machine with the granted permissions. Other people joining a space might use it rather than connecting servers; not
  in the first release.

## How space members come and go

Upstream Team keeps no member list: members are the subagents dispatched under the root session, found by the
subagent machinery; Team adds only the shared task board.

- **Size**: a Team-mode root session is a team on its own, with or without subagents, so a space with only its lead
  Bot, or a lead and one member, is valid.
- **Who adds**: upstream lets only agents add members, with the subagent tool, choosing preset and name (unique per
  creator).
- **What the interface can do**: message a member, interrupt it, change its model. There is no "add member" for the
  interface, so the plugin dispatches the Bots you add on the lead Bot's behalf.
- **After joining**: the model can change; the preset is fixed at dispatch, so changing role means stopping and
  dispatching another; a roster change reaches a member on its next reload; there is no remove, only stop, and the
  plugin hides the stopped member; members share the space's folders and can't be narrowed one by one.

Decided (2026-12-21): members are added by you or the lead Bot, the plugin dispatching yours; changing role means
replacing the member.

## What was verified

Proposed (written 2026-12-21, not yet reviewed). In a scratch environment, the published dsh 0.3.0-rc.4 was installed
with a probe plugin, and each capability the design relies on was tried. There was no model key, so a check means "the
call was accepted and the session recorded it"; how a model behaves is still to test.

Everything the design relies on is there; nothing needs to be overturned. Three things go into the design: how the
host signs in to dsh, how messages carried between spaces are attributed, and where a space's extra folders come from.

| Capability (used for)                                         | Result                    | How                                                                                                                                                                                                              |
| ------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A plugin serves methods (the host calls our plugin)           | Verified                  | The plugin declares upstream Remote methods, accepted by the published build; the host posts `/api/<namespace>/<method>`                                                                                         |
| The host signs in to dsh web                                  | Verified                  | dsh's launch token exchanged for a cookie (`GET /connect?token=…`); the token is new on every start and only printed; a plugin can also register its own authentication                                          |
| Registering Bot presets at run time (custom Bots, the roster) | Verified                  | `agentPresets.register`, a preset made of plugin rows (persona, tool allowlist, skills); memory only, re-registered by the plugin on start                                                                       |
| A root session with a chosen preset (a space and its lead)    | Verified                  | `session/create` with working folder and preset                                                                                                                                                                  |
| The plugin switches a space to Team mode                      | Verified                  | `agentTeams.setEnabled`                                                                                                                                                                                          |
| The plugin dispatches a member for the lead Bot (you add one) | Verified                  | `subagents.startActivation` with the member's preset and name; it appears in the lead's tree, runs that preset, and the lead is told when it ends, unless the plugin says otherwise. Now in `tests/new_space.rs` |
| Posting into another root session (across spaces)             | Verified                  | `agents.get` or `resume`, then `followup` into its inbox; it starts a turn                                                                                                                                       |
| Seeing `present` (versioning deliverables)                    | Verified                  | The `deliverables/presented` session event, with an absolute path and the description; nothing is copied                                                                                                         |
| Adding to the system prompt (the three memories)              | From source; persona seen | `systemPrompt.section`                                                                                                                                                                                           |
| The plugin's own storage (roster, memory, deliverable index)  | Verified                  | `ctx.storageDomain`, tables written to disk one record at a time; a domain's name has only small letters, digits and `_`, a record's key only letters, digits, `-` and `_`                                       |
| Reading sessions and following events (relayed to apps)       | Verified                  | The session methods (list, create, prompt, cancel, events) and streams such as `observeEvent` and `follow` over the `/api/remote.mux` WebSocket                                                                  |
| Decisions only from the SuperAgent or a lead Bot              | Verified for a lead       | The events `user-questions/request` and `approval/request`, which wait for the answer; that members are refused is from docs                                                                                     |
| Schedules on spaces                                           | From docs                 | A schedule targets an existing session, never a member                                                                                                                                                           |
| Extra folders for a space                                     | Verified (0.4.0-alpha.3)  | A workspace with two folders: the lead and a member write in both, also after dsh has started again (`tests/space.rs`)                                                                                           |
| Office previews (deliverables)                                | Verified                  | office-kit's `renderImages`: a PNG for each page of Word, PowerPoint and PDF, and for each piece of a sheet; in dsh's web profile, as the service `officeKit`                                                    |
| Reading deliverable files                                     | Not needed                | The plugin reads its own copies                                                                                                                                                                                  |

What goes into the design:

- **Host sign-in**: the host reads the launch token from what the dsh it starts prints, on the desktop and on
  headless Linux alike. For a dsh that is already running, our plugin registers an authentication only the host uses;
  see [host.md](host.md#how-the-host-reaches-dsh). It registers with the service `connection:authentication`.
- **Message source**: messages the plugin posts into another space can only be marked "user" today. Upstream message
  sources can be extended, so the plugin defines its own, naming the space and the sender, for lead Bots and the app to
  tell them apart. Tried (2026-12-24): a source of our own, with the task in it, is kept in the session log and read back
  after a restart.
- **Extra folders**: a space's workspace holds them, and dsh grants them on every start and reload.

Tried on 2026-12-26 with dsh 0.4.0-alpha.3 and a scripted model (`tests/space.rs`): a root session whose Team
mode goes on right before its first turn has the task board in that turn; the lead starts the members it may pick, by
preset and name, gives them entries of the board and marks them done, and all of that can be followed from outside in
the root session's log (`team/task`); a member that has finished, or failed, is told to the lead, and one that has
finished takes more work by message, also after dsh has started again.

Tried on 2027-01-02 with dsh 0.4.1-alpha.2, a probe plugin and a scripted model, on Linux. The probe isn't in the
repository; each of these gets its test with the code that uses it.

| Capability (used for)                                                     | Result                                                                                                                                                                        |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One preset that leads in a root session and works in a subagent (leading) | Right instructions and tools in both, from the first turn; also when the preset is picked in an empty session                                                                 |
| Upstream's `subagent` from a root session (the SuperAgent hands out work) | `subagent/start` and `subagent/end` carry the run, the parent, how it ended and the result; the one who asked is told; a later message starts the same Bot again as a new run |
| An MCP server and a skill folder on one space's agents                    | The lead and its member had them, an agent in another space didn't. Now in `tests/contents.rs`                                                                                |
| Memory as required context                                                | Reaches the model beside `complete` instructions, and is sent again after it has changed                                                                                      |
| Speaking from the plugin                                                  | `sessionController.prompt`; the same request id twice is one message, also after dsh has started again                                                                        |
| Posting into another space                                                | Into a session that was loaded and into one that wasn't, with a source of our own                                                                                             |
| Answering from the plugin                                                 | A question and an approval, before anyone else did                                                                                                                            |
| A question that nobody answers in time                                    | The agent goes on; the answer reaches it later, also after dsh has started again                                                                                              |
| A schedule made by the plugin and moved to another space                  | Fires there                                                                                                                                                                   |

The plugin and its tests run on the same dsh since then. Only how the plugin loads its parts had to change
([plugin.md](plugin.md#modules)).

Unverified until a model runs: whether a lead Bot hands out work sensibly, whether members use the task board,
and whether a lead Bot hands over what a member made. A fake model server can
cover most of this, and M0's automated tests use it too.

## A2A

A2A (Agent2Agent) is an open protocol for agents from different vendors to find each other, hand out work and return
results. Google released it in April 2025; it is now governed by the Agentic AI Foundation, and v1.0 was frozen in
March 2026. Upstream lists A2A only as a future way to attach subagents; nothing is built.

| A2A              | What it is                                                                       | In DSH                                             | How we use it                                                 |
| ---------------- | -------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| Agent Card       | An agent's introduction: name, description, skills, capabilities, how to connect | Bots (presets) and the roster                      | Each roster entry is written in the card's fields             |
| Skill            | A kind of work an agent does, with tags and examples                             | A Bot's specialties                                | Shown as Specialty; Skill stays for upstream skills           |
| Task             | A piece of work with an id, context, state, history and artifacts                | Task                                               | A2A's states, in plain words in the app                       |
| Message, Part    | A message made of text, file, link and data parts                                | Messages in spaces                                 | DSH protocol messages use the same parts                      |
| Artifact         | What a task produces, updatable in pieces                                        | Artifacts; the ones handed to you are deliverables | Handing over a new version is an artifact update              |
| contextId        | Groups related tasks and messages                                                | A space                                            | A space's tasks share one context                             |
| referenceTaskIds | A new task referring to earlier ones                                             | Follow-ups and messages between spaces             | References use task ids                                       |
| Streaming        | Task status and artifact updates, one by one                                     | Events from the host over link                     | The protocol's events come in these two kinds                 |
| Push             | Calling back the client on change                                                | The push relay                                     | The same idea: a notification is a nudge, details are fetched |

**States**: submitted and working → Working; input-required and auth-required → Needs you (a decision on the card;
answering is a message to the same task); completed → Done; failed → Failed; canceled → Canceled; rejected (the
agent declines) → Handed back, which DSH adds for a Bot returning work outside its field.

**Where it doesn't fit**: A2A is one client to one remote agent. Spaces with lead Bots, members and report levels aren't
in it; nor are memory, schedules or a preset's capabilities. Bots working together inside one dsh keep using upstream
Team.

Decided (2026-12-21):

1. **Only the data model for now**: the DSH protocol's tasks, messages, artifacts and events follow A2A's structure and
   state names; M0 doesn't implement A2A's wire format.
2. **Outside agents as Bots later**: once upstream attaches A2A agents as subagents, the roster can hold outside Bots,
   and other people's A2A agents can join spaces as members.
3. **Our Bots for others later**: publishing an Agent Card for the SuperAgent or a Bot lets other agents ask it for
   work; it meets "other people joining a space" and means exposing the host, to be designed with link.

Sources: [A2A v1.0 Builder's Guide](https://aaif.io/blog/a2a-v1-0-a-builder-s-guide-part-1-discovery-tasks-and-clients);
the A2A specification's `a2a.proto` (`lf.a2a.v1`); upstream design notes on the subagent capability seam and the ACP
subagent backend.
