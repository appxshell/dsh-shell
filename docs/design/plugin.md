# dsh plugin

Our plugin goes into the user's own dsh, runs with it, and implements most of the [DSH protocol](protocol.md). This
design uses only upstream interfaces tried on the published build or read in its source (see
[upstream.md](upstream.md#what-was-verified)). That the plugin implements the protocol is decided, and so is what this page
marks as decided; the rest is proposed.

Decided (2027-01-02), after comparing the plugin with dsh 0.4.1-alpha.2:

- The SuperAgent and lead Bots hand out work with the same tool, upstream's `subagent` ([why](#agent-tools)). Built.
- A question waits two minutes for you. Then the agent goes on with what doesn't depend on it, and your answer still
  counts whenever it comes ([flow 8](#key-flows)). An approval waits for as long as it takes. Built.
- Our presets stay on the native tool registry and don't use upstream's Agent Mode, until the two are compared with a real
  model.

The plugin does only what upstream doesn't: it turns dsh into the DSH protocol, records spaces and tasks, tells an agent
whether it leads, carries messages between spaces, and keeps the memories.

## Installing

- **One package** declaring a `dsh.bundle`, with a patch that adds our plugin rows to the user's dsh configuration.
- **It comes with the host** (built): the host's build makes the plugin and puts it into the library, so the app and
  `dsh-shell` each bring the one that goes with them, and no registry needs to have it. Publishing it on npm stays possible
  and isn't needed for this.
- **The host adds it for you** (built): when dsh runs without the plugin, or with one that speaks another version of the
  protocol, the app says so, and with your yes the host writes its copy to `dsh-shell/plugin` in dsh's folder and has dsh
  add that folder to the web profile, by upstream's own `dsh plugin`. dsh links it, so nothing is downloaded. What dsh has of
  the plugin from anywhere else gives way to it.
- **It follows the host** (built): your yes covers later versions too, and the app says so. Before the host starts dsh, it
  brings its copy there up to date.
- **Versions**: the plugin carries its DSH protocol version, which the host checks on connecting. It also names the one
  version of dsh that it is made for, and dsh refuses it in any other; the host then says which of the two to update.

## Modules

| Module         | Does                                                                                                                                                                        | Built so far, in `plugin/src/`                                                                                                                                                                                         | Upstream it uses                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Protocol entry | Every protocol method and the `Sync` stream; numbers every change, for the host to resume from                                                                              | `protocol/`: reading, speaking, answering, stopping, and `Sync` without numbers                                                                                                                                        | The plugin's Remote methods                                                                                             |
| Timeline       | Reads what was said in a space, tells it as it is said, with what the lead is doing, and puts what you say to the lead                                                      | `timeline/`: words, tasks and handoffs; `activity/`: what a lead did                                                                                                                                                   | `sessionController.prompt`, `sessionQuery`, `agent/assistant-stream`                                                    |
| Records        | What the methods answer from, in memory and in dsh's storage; tells every change; drops a space whose session was deleted                                                   | `records/`: spaces and tasks                                                                                                                                                                                           | `storageDomain`, `workspace/session-deleted`                                                                            |
| Roster         | The SuperAgent, and built-in and custom Bots; registers each as one upstream preset, with the row for leading in it; builds its Agent Card                                  | `roster/`: the SuperAgent and three Bots, without cards; agents know the Bots' Chinese names, which the app shows                                                                                                      | `agentPresets.register`                                                                                                 |
| Leading        | Tells each agent, when it is created, whether it leads: instructions, tools, Team mode                                                                                      | `leading/`; what the space adds is under Contents                                                                                                                                                                      | `agent/created`, `systemPrompt`, `tools.restrict`, `agentTeams`                                                         |
| Spaces         | The default Space and all others: workspaces, root sessions, members the person adds, a new session when the default Space's topic changes                                  | `spaces/`: makes the default Space, and any other with the lead, members and folders picked, and changes it or puts it away; one from dsh's own interface is there once a session on a Bot's preset has its first turn | `workspaceRegistry`, `sessionController`, `subagents.startActivation`, `workingDirectory`, `workspace/session-archived` |
| Contents       | The MCP servers and skills of a space: tries a server, keeps its secrets apart, gives all of it to the agents at work there, and has the person asked before a tool is used | `contents/`                                                                                                                                                                                                            | `mcpClientHost`, `credentials`, `loader`, `tools/pre-execute`, `agent/created`                                          |
| Tasks          | Records work between cards as A2A tasks and moves them with upstream events                                                                                                 | `tasks/`: work handed to a Bot, and the work of each lead; stopping a task and speaking to whoever does it                                                                                                             | `agent/status`, `subagent/start` and `subagent/end`; the session's own events; an agent's `cancel`, `subagents.prompt`  |
| Decisions      | Turns questions and approvals into `Decision`s and passes your answer back, whichever interface you answer in                                                               | `decisions/`                                                                                                                                                                                                           | `user-questions/request`, `approval/request`, `userQuestions.answer`                                                    |
| Deliverables   | Copies a version on every `present`, builds the `Deliverable`, and opens and draws the copies                                                                               | `deliverables/`                                                                                                                                                                                                        | The `deliverables/presented` session event, `officeKit`                                                                 |
| Sign-in        | Lets the host find this dsh and sign in to it ([how](host.md#how-the-host-reaches-dsh))                                                                                     | `sign-in/`                                                                                                                                                                                                             | `connection:authentication`, `webServer`                                                                                |
| Memory         | The three memories: into each agent's context; tools to remember and forget; the person's changes                                                                           |                                                                                                                                                                                                                        | `systemPrompt.context`, `tools.register`                                                                                |
| Delivery       | `send_to_space`: messages between spaces and the SuperAgent in spaces, with our own message source                                                                          | `delivery/`: between spaces, and what you said to the SuperAgent with it                                                                                                                                               | `sessionController.resolveAgent`, agents' `followup`; an extended message source                                        |
| Schedules      | Ties upstream's schedules to the spaces, tells each lead its own, and gives them to the person                                                                              | `schedules/`                                                                                                                                                                                                           | `schedule`, `dsh-tool-schedule`, `tools.guard`, `systemPrompt.context`                                                  |

`index.ts` loads the parts that watch and serve: the roster, sign-in, the default Space and the protocol entry. From
0.4.1-alpha.2 on, awaiting a plugin fails while a service it needs isn't there yet, so a part that only waits must not be
reported as one that can't start; `settle()` tells the two apart.

Files that presets name are loaded by dsh, so each is built as a file of its own. There is one, `leading/`. A tool of ours
belongs to the module it is for.

## Where data lives

All business data stays in dsh; the host keeps none.

- **Upstream session logs**: every space's messages and the members' work, kept by upstream.
- **Plugin storage**: upstream's key-value tables. Built: spaces and tasks, as the protocol's own messages in proto JSON;
  a deliverable is an artifact of the task it came from, so there is no table of them. To come: Bots (persona,
  specialties, tools, skills, version) and sync (sequence and recent changes).
- **Files**: a copy of every deliverable version under `dsh-shell/deliverables` in dsh's folder, by deliverable and
  version. The default Space works in `dsh-shell/spaces/default` there. Memory is files too (below).

## Key flows

1. **Create a space**: a workspace of dsh for this space alone, with its folders, or one empty folder of its own when it
   has none; in it a root session with the lead Bot's preset, Team mode on; the space recorded, a space change pushed.
   No lead chosen means the General Bot. What the space is for is put to the lead as your first words there, so it starts at
   once. Built ([folders](#a-spaces-folders)). A root session that you start on a Bot's preset in dsh's own interface is a space
   too, from its first turn. The
   default Space isn't created by anyone (built): once dsh has started, the plugin makes a workspace with an empty folder
   and a session on the SuperAgent's preset, unless they are there. Every root session on the preset
   `dsh-shell-superagent` is in it.
2. **You speak in a space**: the plugin puts the message into the root session with `sessionController.prompt`, which also
   opens a session that isn't loaded. The A2A message's id is the request's id, so a message sent twice counts once, also
   after dsh has started again. The lead's reply becomes an A2A message to every app, attributed to the lead, after
   its pieces as the model writes them. While the lead works, your message waits (upstream's `queue`) rather than cutting in
   (`steer`), which would change what it is doing without your seeing why. Built. To come: a mention of a member is passed to
   that member.
3. **A task opens**: the lead Bot opens a task with the `task` tool when it takes on real work and names it for you;
   if it dispatches a member, raises a decision or hands over a deliverable without one, the plugin opens it. Progress
   comes from members starting and finishing and from what the lead writes with `task`. Built: what the plugin opens, one
   task for all of it, which ends when the lead has nothing more to do, no member works and nothing waits for you.
4. **A member is added**: by you or the lead Bot; the plugin dispatches a subagent from that Bot's preset for the lead,
   named after the Bot, and gives it the space's skills and MCP servers ([built](#what-a-space-adds)). Built: those you pick when you
   make the space, and those that its lead brings in later with upstream's subagent tool, each once. Upstream has no member
   without work, so the plugin starts one for the lead and stops it at once, before it does any work. From
   then on it is there by its name, also after dsh has started again, its lead is told so, and the first message from its lead sets it to work.
   You add one to a space that is there already in the same way, and take one out again: upstream only stops a subagent, so the
   plugin keeps which sessions are whose, interrupts them, and denies the lead the tools that would set that Bot to work.
   Its session stays, and it goes on in it when it is put in again. Built.
5. **The SuperAgent hands work to a Bot**: with upstream's `subagent` tool it picks a Bot from the roster (or the one you
   named), names the work in your words, and writes the whole request, because a Bot doesn't see the space. The Bot runs as a
   subagent under the default Space's root session, and the plugin opens a task when it hears `subagent/start`, titled with
   the tool's `description`. You and the SuperAgent can go on talking. When the subagent ends, for whatever reason, the task ends with it (completed, failed,
   canceled or rejected), and upstream gives the SuperAgent the result, which starts its turn. A follow-up goes to the same
   Bot by message; that is a new run, and a new task that refers to the earlier one. When dsh stops while a Bot works, the
   result is lost and the task fails (flow 11). Built.
6. **Across spaces**: the SuperAgent or a lead Bot uses `send_to_space`; the plugin opens the other root session if it
   isn't loaded (`sessionController.resolveAgent`) and posts into it, with a source naming the space and sender; the other
   lead's reply comes back the same way. Upstream has a tool that sends to any session, but it knows no spaces, would reach
   the default one, and doesn't cap round trips. Built ([how](#messages-between-spaces)).
7. **A space is put away** and taken out again: dsh's own archive, which stops all work in the session and lets none begin. The
   plugin follows dsh's events for it, so it also counts when it is done in dsh's interface; it ends the space's tasks as
   canceled and tells the other spaces nothing more of it. Before, it pauses the space's schedules, as dsh deletes those that go on. Deleting a space stays with dsh's interface. Built.
8. **Decisions**: when the SuperAgent or a lead Bot asks you with upstream's question tool, or an action needs
   approval, the plugin moves the task to Needs you, creates a `Decision` and triggers a notification; your answer goes
   back upstream and the task returns to working. Upstream auto-rejects members' approvals, so members can only pass
   questions to the lead Bot. Whoever answers first, the app or dsh's own interface, answers for both. A question is asked
   with upstream's timed mode: after two minutes without an answer the agent goes on, the task stays in Needs you, and the
   answer, when it comes, reaches the agent as a message, also after dsh has started again. An agent that can't do anything
   without the answer can choose to wait for as long as it takes, which upstream's tool offers it. Built, but for the
   notification.
9. **Deliverables**: the plugin heeds `present` only in the spaces' root sessions; what members make, the lead Bot hands
   over again. It copies the file as a new version, builds the `Deliverable`, and tells it in the space it was handed
   over in, as a message with the files. Built. To come: telling it in the default Space by the other space's report level. The same path handed over
   again in the same space is a new version.
10. **The default Space goes on**: when the context nears full, upstream's compaction sums it up inside the same session.
    Only when the topic changes does the plugin start a new root session, with a summary and the SuperAgent's memory, and
    add it to the default Space; you still see one space. Schedules move to the new session.
11. **Start and recovery**: on load, the plugin re-registers every Bot preset from storage; the tasks under way
    when dsh stopped have failed (built); when the host reconnects, sync resumes from the host's last sequence.
12. **A session is deleted in dsh's own interface**: possible since 0.4.1. The space whose root session it was goes, with its
    tasks, and the copies of its deliverables stay in dsh's folder; the default Space gets a new session instead.

### Messages between spaces

Built (2027-01-02). What the design left open is settled here.

- **Whom a lead can write to** it is told in required context: the other spaces by title and id, without the default one. It
  hears of it again when that has changed.
- **A message waits** until the other lead is done with what it is at (upstream's `followup`), as what you say does. So it
  can't get in between a question and your answer.
- **The default Space takes answers only.** Another space can answer each message of the SuperAgent's once, and nothing else.
  The answer reaches the SuperAgent and not the timeline: the SuperAgent tells you what it comes to.
- **Whose word it is** the message says before and after the text, and the instructions of every lead say that it is never
  yours: no leave for anything, and no answer to what you were asked. dsh's approvals and questions can't be answered by it
  in any case.
- **The SuperAgent represents you.** When you tell it something for a space, it passes that on word for word, in `persons_words`
  beside its own message. The plugin looks the words up among the last ten things you said in the default Space, so that they
  are yours and not its idea of them, and says so to the other lead, which takes them as if you had said them there. What the
  SuperAgent adds is still its own word, and neither is leave for what has to be asked of you or an answer to it. Only
  the SuperAgent's tool has this. Both timelines show your words with the message.
- **The end of it**: one thing that you say can set off 12 messages between spaces, whichever spaces they are between, so
  neither two that answer each other nor a ring of several goes on for ever. Each message carries the word of yours that it
  goes back to and its number, which is how the count outlasts a restart. The thirteenth is refused, and the SuperAgent is
  given it, to ask you whether they should go on. Anything you say in one of those spaces, or an answer to its lead's
  question, starts a new count there; a schedule does too, as it is you who set it up.

## Agent tools

| Tool                 | For                   | Does                                                                             |
| -------------------- | --------------------- | -------------------------------------------------------------------------------- |
| `send_to_space`      | SuperAgent, lead Bots | Posts in another space. Built                                                    |
| `task`               | SuperAgent, lead Bots | If real runs need it: opens a task, renames it, reports progress, ends it        |
| `remember`, `forget` | SuperAgent, every Bot | Writes to or deletes from its own memory; the lead Bot writes space notes. Built |
| `roster_lookup`      | SuperAgent, lead Bots | With custom Bots: finds who in the roster is good at what                        |
| `draft_bot`          | SuperAgent            | With custom Bots: drafts a new Bot from your words, saved only once you confirm  |

Upstream's own tools are used as they are: `present` for deliverables, upstream's question tool for asking you, the
subagent tool and messages for handing out work, and the task board inside a space.

**Why not a tool of our own for handing out work** (decided 2027-01-02): upstream's does the same with the same presets,
takes follow-ups, and tells the one who asked when the work is done, so we need neither our tool nor our event. The price:
the Bots it offers are fixed when a session loads, so a Bot you make later can't be picked until the SuperAgent's session
loads again. There are only built-in Bots now; custom Bots have to solve it when they come.

`roster_lookup` and `draft_bot` wait for custom Bots: the few built-in ones fit in the instructions. `task` waits for real
runs, because the plugin already opens tasks by itself.

## How a Bot's preset is made

- Every agent of ours has only its own instructions as its system prompt (upstream's persona, `complete`), because dsh
  otherwise adds what a coding agent needs to know about dsh. It also has the time and upstream's compaction.
- Our own instructions replace the whole system prompt, so what another plugin adds to it is dropped, ours included. What
  must reach an agent besides them goes in as context that is marked required (read in source, and tried).
- Our tools come with the plugin for leading, a row in every preset and a file of our package given by its
  address.
- Each Bot is an upstream preset made of upstream plugin rows: persona (what it covers, how it works), tool allowlist,
  skills, connectors.
- A Bot's instructions say what its field is. How to lead, and how to be handed work, is said apart from that.
- **Leading is a plugin of ours in every Bot's preset** (decided 2027-01-01, [why](domain.md#presets-bots-and-capabilities)).
  In a space's root session it gives that one agent the instructions for leading, our tools, Team mode, and upstream's for
  asking you, for `present` and for starting members; in a subagent it gives only how to work for a lead. Upstream can
  register tools and instructions for one agent. The SuperAgent, leading the default Space, gets the roster's Bots to hand
  work to, without Team mode. The row chooses when dsh tells that the agent was created (`agent/created`), which is before its
  first turn; a member's tools for leading are taken away then. Built. Three things to know:
  - A session can still change its preset until its first turn, and dsh doesn't tell that its agent was created again. So a
    preset gives every agent what a lead has, and the row takes it from members, whose preset never changes.
  - Upstream's tools for messages tell every agent, in required context, to report with `send_message`. Members don't have
    it, so the row takes that away too: a member's last message is its report.
  - Before, the lead of every space had a preset of its own, `dsh-shell-space`. dsh can't change the preset of a session that
    has begun, so it stays registered, hidden from the picker, as the General Bot, and the spaces from then go on.
- Our tools are only for who leads, the SuperAgent included; members use only upstream's.
- A lead is told whom it can bring in, both in the instructions and as the only presets its subagent tool takes, and in required
  context who is a member already. Upstream's
  notes on Team and on subagents don't reach our agents, whose instructions are the whole system prompt, so the lead's
  say how to use the task board.
- A space adds capabilities: the skills, MCP servers and connectors in its settings, its folders (connected GitHub
  repositories included) and its permission tier are given to the lead Bot and every member; the Bot's preset itself isn't
  changed, and no preset is made per space.

## What a space adds

MCP servers and skills are built ([protocol](../reference/protocol.md#what-is-in-a-space)); [folders](#a-spaces-folders) are
set when the space is made, connectors and the tier are to come.

- **As upstream's plugins on one agent**: its MCP client for each server, and a registry of skills with the `skill` tool. An
  agent gets them when it is created, before its first turn, and whenever the person changes something, so a lead that is in
  the middle of a long matter needs no new session. An agent waits 10 seconds for a server at most, and gets its tools later
  when the server is slower.
- **Only the space's own skills**: the registry is theirs alone, or agents would also get those for programmers that dsh finds in
  a person's folders. Skills that come with a connected repository are to come with repositories.
- **Secrets** go to dsh's store of credentials, as `DSH_SHELL_…`, and the configuration names them as upstream lets it
  (`${credential:…}`). What a person types can't name one, or a server could be given any key that dsh has. An argument that looks
  like a key goes there too.
- **Asking before each use**: dsh runs an MCP server's tool without asking anyone, whatever the permission preset. Our
  scenarios have every sending, posting and paying become a decision, and dsh doesn't pass on what a server says of its tools
  (MCP's `readOnlyHint`, which would be its maker's word anyway). So each use is an approval, unless the person has said
  that the server only looks things up. Upstream rejects any approval that a subagent asks for, so a member is told to leave it
  to its lead.
- **What a server writes about itself** for the system prompt doesn't reach our agents, as theirs is `complete`. Its tools'
  descriptions do.
- **Programs are added at the host's own computer.** A paired device has full control otherwise, but naming a program would let
  whoever holds a lost phone run anything on the computer. So a `dsh-shell` without a screen takes servers at an address only, until
  it has a command for it.

## A space's folders

Built, settled on 2027-01-02 with making a space:

- **Every Bot has upstream's tools for files**, to read, write, change and find them: in the folders of its space, or in the one of its
  own that a space without any gets. So whoever leads can hand over a file itself.
- **Agents are told where the folders are**, in required context, and that what is in them is yours. A space's own folder isn't
  worth a word.
- **dsh keeps agents from writing elsewhere, but lets them read anything that you can**, dsh's keys included. An agent that reads
  pages of the web, which can try to give it orders, shouldn't have that. So before upstream's tools look outside the folders, you are
  asked, as for an MCP server's tool; a member is refused and says what it would have needed. What dsh lets everyone write in,
  folders for temporary files, stays open: it puts there what is too long for an answer.
- **Some folders are never taken** ([which](../reference/protocol.md#making-a-space)), because a space in them could read
  everything without asking.
- **A phone can't name a folder**, for the same reason that it can't name a program, and isn't shown where any is. It sees the
  names of those that spaces work in, and can pick among them. A `dsh-shell` without a screen therefore makes spaces without folders only,
  until it has a command for it.
- **Each space has a workspace of its own in dsh**, whose folders these are, also when another works in the same ones.
- To come: changing the folders of a space that is there, and GitHub repositories.

## Memory

Built (2027-01-02, [protocol](../reference/protocol.md#what-agents-remember)). What the design left open is settled here.

- All three memories are Markdown files under `dsh-shell/memory` in dsh's folder: one for the SuperAgent, one per Bot,
  one per space's notes. People can read them; viewing, editing and deleting in settings edit these files.
- **An entry is a line**, and there is nothing else in a file: a fact that makes sense on its own can be corrected, replaced
  and deleted on its own, by the person and by an agent. Its id comes from its text, so nobody who changes a file by hand has
  to know of ids.
- The plugin gives each agent the right memory by the session's card: the SuperAgent's in the
  default Space, a Bot's own for that Bot, the lead Bot's and the space notes in every other space's root session. It goes in
  as required context, not in the system prompt, and dsh sends it again only when it has changed.
- **Members remember too**, with the same two tools, but only for their own role. Who leads writes the notes, as it is who
  answers for the matter.
- Agents write only through `remember`; the plugin checks length. A memory is before its agent in every conversation, so it has
  10,000 characters at most. When it is full the agent has to drop something first.
- **Private matters**: for each thing it remembers, an agent has to say whether it is about somebody's health, money, beliefs or
  intimate life. The plugin then keeps it out of the SuperAgent's memory, unless the agent says that the person has asked for it. Whether it
  says so rightly is the model's judgement, as the plugin can't tell what a text is about.
- **Where it could go wrong**: an agent that reads pages of the web can be told by one to remember something. So each is told to keep
  only what the person or its own work has shown, what it remembers comes back with the words that it is no leave for anything,
  and all of it is in sight of the person.

## Schedules

Built (2027-01-02), on upstream's `dsh-schedule`, which keeps the times, survives a restart and wakes the lead's session. What the
design left open is settled here.

- **A schedule belongs to a space** because it tells that space's one session. Upstream's tools can also open a new conversation
  each time, which nobody would see in the app, so the plugin refuses that. Nor can a lead change or see another space's:
  `schedule_list` and `schedule_view` are taken away, and its own are in required context instead, without when each is next, as
  that would change the context every time.
- **Only when you ask** does a lead set one up, which upstream's tools say and our instructions repeat. It may offer one. Members
  have no such tools.
- **What you see** when one is due is your instruction on the timeline, marked as scheduled, and then the answer. The task that
  comes of it has the schedule's title.
- **Agents write upstream's rules** (RFC 5545). The plugin puts those that come to once, daily, weekly or monthly in these words for
  the app; any other stays as it is, and the app shows when it is next.
- **A month without the day** has its last day instead. Upstream would leave that month out.
- **Work in several spaces at once** isn't held back. Upstream gives one session all that is due at the same moment in one message, and
  after a pause of the host only the latest time of each.
- Without upstream's service, as in a dsh of another make, there are no schedules and all else works.

## Permission tiers

How often a space asks you for leave ([interaction.md](interaction.md#tasks)) maps onto upstream permission presets,
each a pairing of sandbox mode and approval policy:

| Tier        | Upstream pairing                         | Meaning                                                                              |
| ----------- | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| Read only   | Read only, ask before any change         | Reads files and changes nothing                                                      |
| Ask me      | Workspace write, ask each time (default) | Works in its own folders; asks before every risky action                             |
| Auto review | Workspace write, automatic review        | Upstream's automatic review decides and asks only when unsure; experimental upstream |
| Full access | Full access, never ask                   | Never asks; for spaces you trust                                                     |

Upstream takes two answers to an approval: allow this once, or refuse. To be asked less, you raise the space's tier.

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
