# Domain model

[ARCHITECTURE.md](../ARCHITECTURE.md) says how the programs split; this page says what the product holds, how the
pieces relate, which part owns each, and which upstream concept carries it. Definitions are in
[GLOSSARY.md](../GLOSSARY.md).

The product has two levels. The first is the spaces people enter and talk in. The second is the work behind them, where
Bots do the work and people see only progress and results. You start with one space, the default one, where you talk
with your SuperAgent, your contact and representative; every other space is for one ongoing matter, where you, the
SuperAgent and Bots can all post, run by one lead Bot. A Bot keeps an agent in one domain the way people think of a
profession. Business data lives in dsh (session logs and our plugin's storage); the host stores none, and the app only
caches.

Everything on this page is decided (2026-12-21 and 2026-12-22; that everything is a space, 2026-12-26; that leading is a
capability, 2027-01-01) unless marked.

## Entity relationships

```mermaid
erDiagram
  PERSON ||--|{ DEVICE : "pairs"
  DEVICE ||--o| PUSH_TOKEN : "has"
  PERSON ||--|| SUPERAGENT : "has"
  SUPERAGENT ||--|| SPACE : "leads the default one"
  PERSON ||--|{ SPACE : "owns"
  SPACE }o--o{ BOT : "lead and members"
  SUPERAGENT ||--o{ BOT : "hands work to"
  SPACE ||--o{ MESSAGE : "holds"
  SPACE ||--o{ TASK : "holds"
  SPACE ||--o{ DELIVERABLE : "holds"
  SPACE ||--o{ SCHEDULE : "holds"
  TASK }o--|| BOT : "done by"
  TASK ||--o{ DECISION : "raises"
  TASK ||--o{ ARTIFACT : "produces"
  ARTIFACT ||--o| DELIVERABLE : "the one handed to you"
  DELIVERABLE ||--|{ VERSION : "keeps"
  DECISION }o--o{ DELIVERABLE : "may attach"
```

Messages, tasks, deliverables and schedules all belong to a space. The default Space has no Bots of its own; every other
one has at least its lead Bot. Memory, capabilities, Agent Cards and the task board are attributes of the SuperAgent,
Bots and spaces rather than entities of their own.

## Objects

| Object       | What it is                                                                                                                                                                     | Owned by                                                                                | Upstream                                                                                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Person       | The one person a host serves                                                                                                                                                   | Account and model credentials stay in dsh; DSH adds no account                          | dsh sign-in and API key                                                                                                                                                                                                                                              |
| Device       | A phone, computer or browser running DSH Shell                                                                                                                                 | link (pairing, identity); the host (push token, permissions by device); the app (cache) | None; dsh doesn't know devices                                                                                                                                                                                                                                       |
| SuperAgent   | One per person: understands, hands out work, sums up, coordinates across spaces, represents you in them, brings you decisions                                                  | The plugin (preset, instructions, dispatch rules)                                       | An agent preset on the default Space's root sessions; one Agent Card                                                                                                                                                                                                 |
| Memory       | About you (SuperAgent), a role's experience (each Bot), one matter's notes (each space but the default one); viewable, editable, deletable                                     | The plugin, in dsh's data folder                                                        | None upstream; ours                                                                                                                                                                                                                                                  |
| Bot          | A professional role such as Researcher, Writer or Calendar, growing into it with its own memory; the roster has the General Bot                                                | The plugin's Bot roster                                                                 | An agent preset (persona, instructions, tools, skills); in a space, a subagent started from it; one Agent Card                                                                                                                                                       |
| Capabilities | The tools, skills and connectors a Bot may use                                                                                                                                 | Upstream plugins in dsh, installed by the user                                          | plugins, skills, connectors, MCP                                                                                                                                                                                                                                     |
| Space        | Where you talk with your agents and they work, run by a lead. The default one has you and the SuperAgent, who leads it; every other is for one ongoing matter, with a lead Bot | The plugin (lead, members, instructions, notes, report level); messages in dsh's logs   | A workspace of its own. The default one: a chain of root sessions on the SuperAgent's preset, a new one when the topic changes. Every other: a Team-mode root session on the lead Bot's preset, with a shared task board and the workspace's folders; one Agent Card |
| Task         | One piece of work that a space's lead hands out or does; you see its state and results                                                                                         | dsh (subsessions, task board); the plugin summarises                                    | A subagent's session, or a task-board item; long-running work uses a goal                                                                                                                                                                                            |
| Decision     | A question for you or an action for you to approve                                                                                                                             | The request sits in dsh's session; the plugin rewrites it; the host sends the push      | user-questions, user-approval, action cards; root sessions only                                                                                                                                                                                                      |
| Deliverable  | What you and the agents made, handed to you: documents, pages, sheets, decks, images, files, published links                                                                   | Files on the host's machine in dsh's folder; the plugin keeps the index                 | Files declared with the `present` tool (path and description, no copy); Office previews from upstream rendering                                                                                                                                                      |
| Schedule     | Has a space do something at a time or on repeat                                                                                                                                | dsh                                                                                     | schedule, targeting the space's current root session                                                                                                                                                                                                                 |
| Push token   | What a device receives notifications with                                                                                                                                      | The host, by link device identity; deleted when the device is revoked                   | None                                                                                                                                                                                                                                                                 |

## Relationships

- A person has one SuperAgent and one default Space, and opens any number of others; every device shows the same ones.
- Tasks come from two places: the SuperAgent hands one straight to a Bot, or a space's lead takes on what you ask of it
  because it needs more than an answer. The second kind is the lead's own, the SuperAgent's included.
- Whoever does a task can split it further, a space's lead Bot onto the task board for the space's Bots; you see only
  the top one.
- A space's participants are you, the SuperAgent and several Bots, one of them leading; the default Space's are you and
  the SuperAgent. A message that mentions no one goes to the lead; a mention goes to whoever is mentioned. Bots heed
  only messages that mention them and work assigned to them, so they never take orders from you and the SuperAgent at
  once. A Bot can be in many spaces; a space doesn't change its domain.
- A decision belongs to a task; one that nothing was under way for opens the lead's own. Only a space's lead raises one; only you see it, not the
  space's other participants; your answer returns to the original request.
- A deliverable belongs to a space and comes from a task. Only the space's lead hands one over; member Bots give
  their files to the lead Bot. You open it in deliverables and ask for changes in its space; a decision can carry one
  ("read this draft, then decide whether to send it").
- Spaces talk by message: posting in another space or @-mentioning it in your own. The other lead Bot answers, and both
  sides see the exchange. The default Space can reach every other this way, but none reaches it: the SuperAgent brings
  there what they have for you, and what they answer when it has written to them. Upstream Team messages stay inside one session tree, so the plugin carries messages
  between spaces.

## The two lanes

- **Person to agent**: you talk in spaces, the default one first, and answer decisions. Tasks and Bots are places to
  look and configure. You can step into a space any time but needn't watch them; the SuperAgent reports each space in
  the default one at its report level. In data, this lane is the messages you send and your answers.
- **Agent to agent**: the SuperAgent hands work to Bots (subagent delegation); in a space the lead Bot splits work and
  assigns members, who work through the task board and messages (Team). You don't watch this lane; it surfaces only as
  task states and results. In data, it is subsessions and task boards.
- **Where they meet**: you step into a space or @-mention a Bot; when work ends its space's lead reports there and hands
  over deliverables; when work needs you, the lead raises a decision.

## A task from start to end

1. **Raised**: you say something in a space, or a schedule fires; the space's lead hands it out, naming it in words
   people understand, or does it with what the space has.
2. **Working**: a Bot works in a subsession, or the lead and its members do; the tasks page shows progress.
3. **Needs you**: while a decision is open the task waits here, and returns to working once you answer.
4. **Ended**, one of four: completed (the result goes back to whoever handed it out and is reported in the space),
   failed (with the reason and next step), canceled (you stopped it, or told the SuperAgent or lead Bot to), rejected (the Bot
   judged it outside its field and handed it back).
5. Long-running work (tidy my notes every week) uses an upstream goal and adds a paused state between runs.

You never change a task's state directly: you tell the SuperAgent or the lead Bot, and they stop, change or reassign
it. Stopping also has a button (2027-01-02), because a lead that is busy wouldn't hear you in time; the lead is told.

## A decision from raised to handled

1. **Raised**: the SuperAgent or a lead Bot needs your approval for a tool or has a question. Member Bots can't ask you
   (an upstream rule for subagents) and pass the question to the lead Bot.
2. **Rewritten**: the plugin puts it in plain words, with which task it is for and what each answer does.
3. **Notified**: the host asks the push relay to send a content-free notification; an open app shows it directly.
4. **Handled**: your answer returns to the original request and the task carries on. After two minutes without an answer to
   a question, the agent goes on with what doesn't depend on it, but the decision stays and your answer still counts (decided
   2027-01-02); an approval holds its action until you answer. An approval is for this once; to be asked less, you raise the
   space's permission tier.
5. **Withdrawn**: when its task is canceled or ends, it disappears and no longer notifies.

## A deliverable from handover to put away

1. **Handed over**: a Bot makes the file; the SuperAgent or lead Bot hands it over with upstream `present`, names it,
   and notes which task it came from.
2. **Versioned**: the plugin copies the file into its own folder in dsh's as a version; handing it over again
   makes a new version. Upstream `present` records only a path, so without the copy a later edit would lose what was
   handed over.
3. **Notified**: by the space's report level, always in the default Space, a "new deliverable" item appears there; one
   that needs your review comes with its decision.
4. **Viewed and changed**: opened on any device over link. Documents, sheets and decks preview through upstream
   rendering, pages open in the app's sandboxed window, other files download. Changes are asked for in the space and
   come back as a new version; editing in the app comes after M0.
5. **Put away**: archived or deleted by you. Deliverables already handed over stay when their task is canceled or ends.

## The default Space

The default Space is a space like any other: messages, tasks, decisions, deliverables and schedules work in it the same
way, and one screen and one protocol message serve both. What differs follows from who it is for: you and your
SuperAgent, and whatever belongs to no matter of its own.

|                                                                 | Default Space                                                                                                    | Every other space                                |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| How many                                                        | Exactly one, there from the start                                                                                | Any number, opened by you or the SuperAgent      |
| Leaving it behind                                               | Can't be deleted or archived                                                                                     | Archived when its matter is over                 |
| Lead                                                            | The SuperAgent, always                                                                                           | The Bot you choose, otherwise the General Bot    |
| Members                                                         | None. The SuperAgent hands work to any Bot of the roster, each time as a task                                    | Any number of member Bots                        |
| Task board                                                      | None                                                                                                             | One, shared by the lead and its members          |
| Instructions, notes, folders, skills and MCP servers of its own | None. The SuperAgent's memory, which is about you, takes the place of notes                                      | As the matter needs                              |
| Report level                                                    | None: it is where the SuperAgent reports the others                                                              | Everything, results (default), or decisions only |
| Messages from other spaces                                      | None. The SuperAgent brings what matters, at each space's report level                                           | Posted there or @-mentioned                      |
| Agent Card                                                      | The SuperAgent's                                                                                                 | Its own, fronted by the lead Bot                 |
| In dsh                                                          | A chain of root sessions without Team mode; a new one starts when the topic changes, and you still see one space | One root session in Team mode                    |
| In the app                                                      | Shown as Chat, with a tab of its own on the phone                                                                | In the list of spaces                            |

- Work that needs folders, a repository or Bots that stay on it is a matter: the SuperAgent offers to open a space for
  it.
- @-mentioning a Bot in the default Space asks the SuperAgent to hand the work to that Bot; the Bot doesn't join.
- dsh's own interface can delete the session behind a space. The default Space then starts again with a new session; any
  other space goes with its session (proposed 2027-01-02).

## What a space holds

A space other than the default one is the workplace of one ongoing matter: instructions set, GitHub repositories
connected, schedules, skills and MCP servers attached, a lead Bot running its members.

| Content                    | What it is                                                                            | Upstream                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Instructions               | The matter's goal and rules, followed by the lead Bot and members                     | Written into the session by the plugin; upstream also reads a repository's own `AGENTS.md`                  |
| GitHub repositories        | Connected repositories, each a folder on the host's machine: one main, the rest extra | The folders of the space's workspace, the main one first; issues and pull requests need a GitHub MCP server |
| Schedules                  | Have the space do something on time; the result arrives as a message                  | schedule, targeting the space's root session                                                                |
| Skills                     | Know-how for this matter, such as a release process, shared by members                | `.dsh/skills` and `.agents/skills` in a repository load by themselves; others are registered by the plugin  |
| MCP servers and connectors | External tools for this matter, for this space's members only                         | Given by the plugin to the lead and each member when they start; connected accounts are machine-wide        |
| Members                    | One lead Bot and any number of member Bots                                            | The Team-mode root session and its subagents                                                                |
| Task board                 | The work members split among themselves                                               | Agent Team task board                                                                                       |
| Space notes                | Background, progress and decisions                                                    | The plugin                                                                                                  |
| Report level               | What the SuperAgent brings to your default Space                                      | The plugin                                                                                                  |
| Deliverables               | What the space handed over, every version kept                                        | `present`, versioned by the plugin                                                                          |
| Agent Card                 | The space's public profile, fronted by the lead Bot                                   | A2A v1.0                                                                                                    |

A Bot's capabilities in a space are what its preset brings plus the MCP servers and skills the space adds. The space
can only narrow its reach (which repository, which folder, read only).

## Presets, Bots and capabilities

- **Names**: preset in code, docs and upstream work; Bot in the app. A Bot is an upstream agent preset (persona,
  instructions, tools, skills) plus our roster entry and its memory.
- **Leading is a capability of the preset, not another Bot**: a Bot has one preset, and the same one leads one space and is a
  member of another. It is on in a space's root session, where it brings the instructions and tools for leading, and off
  in a subagent. The SuperAgent's preset has it too. A space keeps its lead, because upstream fixes a session's preset at
  its first turn; another lead means another space.
- **The preset brings its own**: MCP servers, connectors and tools on the preset set what the Bot reaches by default;
  a space can add more.
- **A Bot in a space is an instance of the preset**: the space gives it resources and scope (which repository,
  folder, account, read only). MCP servers and skills a space adds apply only in that space; scope can only narrow.
- **Skills are knowledge, added on either side**: the preset brings its domain's skills; a space adds its matter's
  process skills for every member.
- **Memory**: instances keep no long-term memory. Role experience goes back to the Bot's memory; the matter's progress
  and decisions go to the space notes.
- **Upstream**: each instance is a subagent started from the preset; its permissions are fixed at start and can't
  grow, and folders follow the space. A space's MCP servers and skills reach those at work too
  ([how](plugin.md#what-a-space-adds)). Narrowing by
  repository or account has no upstream support yet (see [upstream.md](upstream.md)).

## Aligned with A2A: three Agent Cards

A Bot is an agent with a clear outer boundary, which is what A2A is about, so A2A is the contract for Bots. In A2A the
outside sees only the card, never how the work is done inside.

| Card                                            | Fronted by     | What the card says                                                                                            | Inside                                          |
| ----------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Bot card                                        | The Bot        | What it covers, its specialties with examples, the formats it accepts and returns, accounts it needs, version | The upstream preset and its memory              |
| Space card, for every space but the default one | The lead Bot   | What the space is for, and the specialties its members cover together                                         | Upstream Team: who the members are stays inside |
| SuperAgent card, also the default Space's       | The SuperAgent | Acts for you, can find your Bots and spaces                                                                   | The default Space's root session                |

- **Between cards, the A2A model**: the SuperAgent handing work to a Bot, spaces messaging each other, and later
  outside agents reaching us all use tasks, messages, artifacts and task states.
- **Inside a card, no A2A**: the lead Bot and members use upstream Team; nothing inside one dsh detours through A2A.
- **It matches what was decided**: spaces talk only by message; in a space only the lead Bot raises decisions.
- **When A2A is spoken for real**: M0 shapes the DSH protocol on A2A v1.0's structure and state names. Opening a real
  A2A interface, and bringing outside A2A agents in as Bots, come later.

### Task states

A2A's states, in plain words in the app:

| A2A state          | In the app  | Meaning                                                              |
| ------------------ | ----------- | -------------------------------------------------------------------- |
| submitted, working | Working     | Handed out, or being done                                            |
| input-required     | Needs you   | Needs information or a decision; a decision appears on the task card |
| auth-required      | Needs you   | Needs you to sign in to or authorise an account                      |
| completed          | Done        | Result and deliverables handed over                                  |
| failed             | Failed      | With the reason and next step                                        |
| canceled           | Canceled    | You stopped it, or told the SuperAgent or lead Bot to                |
| rejected           | Handed back | The Bot judged it outside its field and returned it                  |

An ended task takes no new messages; a follow-up opens a new task that references the old one, which is how a
deliverable gets a new version. Answering a decision is a message to the same task.

### Other changes from A2A

- **The roster follows the card's fields**: what a Bot is good at has a fixed shape.
- **Work goes by the card**: picking a Bot, or a lead Bot for a new space, matches the card's specialties and
  examples; the General Bot takes what matches nothing.
- **A space is a context**: the tasks and messages in a space share one context id.
- **Messages and artifacts come in parts**: text, files, links and structured data; artifacts can stream, so apps show
  what is done first.
- **Artifacts and deliverables are named apart**: every task output in the protocol is an artifact, including what
  Bots pass each other, and stays with its task; the ones handed to you are deliverables, in the deliverables tab,
  versioned.
- **Two kinds of event**: task status updates and artifact updates.
- **Extensions for what A2A lacks**: spaces, people talking in them, memory and schedules are DSH's own A2A extensions;
  A2A itself is unchanged.

What is not aligned: how people talk in a space, @-mention Bots, and what a space looks like are interface, which A2A
doesn't cover.

## Settled details

1. A space needn't have folders; one that works on files can have one main folder and any number of extra ones.
2. Bots have their own memory: a Bot is a role that keeps evolving, remembering the experience of its role; the
   SuperAgent's memory is about you.
3. Between Bots in a space, only handoffs, results and questions show; the details of the work fold away.
4. Decisions never expire, also when the agent has gone on without the answer; they are withdrawn only when their task ends;
   notifications go out once.
5. Round trips between spaces are capped: past a number of exchanges about the same thing, it stops and goes to the
   SuperAgent to ask you. The same thing is what comes of one thing you said, and the number is 12 messages in all
   ([how](plugin.md#messages-between-spaces), 2027-01-02).
6. Custom and built-in Bots share one roster; built-in ones are marked, can be copied and changed, and can't be
   deleted.
7. Everything is a space, and there is no other kind of place (2026-12-26,
   [0012](../decisions/0012-everything-is-a-space.md)). What you and the SuperAgent say to each other is in your default
   Space; how it differs is under [The default Space](#the-default-space).
8. A new space's lead Bot is optional, defaulting to the General Bot. The SuperAgent creating a space does the same:
   the Bot whose domain fits, otherwise the General Bot.
9. Other people joining a space later: the model leaves room (a participant records which person it belongs to; each
   person brings their own SuperAgent); not in the first release.
10. Schedules belong to a space, never to a Bot; the space's lead runs them, and the result arrives as a message in that
    space.
11. A space other than the default one has its own notes: the matter's background, progress and decisions.
12. A space other than the default one has one of three report levels: everything, results and things for you to see
    (default), decisions only.
13. Details from sensitive domains such as health and money are not written into the SuperAgent's memory by default;
    they stay with that Bot and space.
14. Chatting with one Bot alone is a two-person space; no new object.
15. Only a space's lead raises decisions; member Bots pass questions to it.
16. Deliverables stand on a level with decisions, as their own object and their own place in the app.
17. The plugin copies each deliverable as a version on handover; documents, sheets and decks preview through upstream
    rendering, pages open in a sandboxed window; editing in the app comes after M0.
18. Space members are added by you or by the lead Bot; the plugin dispatches the ones you add on the lead Bot's
    behalf. A space with only its lead Bot is valid. A member's role is fixed once dispatched; to change it, replace
    the member. Removing a member stops it and hides it.
19. Aligned with A2A: each Bot, space and the SuperAgent has an Agent Card; work between cards uses A2A tasks,
    messages, artifacts and states, and inside a card stays upstream Team; task states include rejected and
    auth-required.
