# DSH Shell

DSH Shell is a personal agent for everyday people. You talk to your SuperAgent in your default Space; it answers, hands
work to Bots, or opens another Space, where a lead Bot runs a small team. These are the words the product, the code and
these docs use. Product names (DSH Shell, SuperAgent, Bot, Space) stay in English in Chinese text too.

## Language

### Spaces

**Space**:
Where you talk with your agents and they work. Everything you say, and every task, deliverable and schedule, is in one.
A lead runs it. You start with your default Space and open others, each for one ongoing matter.
_Avoid_: room, channel, workspace, project, team, session, thread

**Default Space**:
The Space that is there from the start, with only you and your SuperAgent in it, for whatever belongs to no other Space.
Your SuperAgent leads it, it can't be deleted, and every device shows the same one. The app calls it Chat.
_Avoid_: conversation, main chat, private chat

**Lead**:
Who runs a Space, answers for what comes out of it, and is the only one in it who can raise a decision or hand over a
deliverable: your SuperAgent in the default Space, a lead Bot in every other.
_Avoid_: owner, host, manager

**Participant**:
Anyone who can post in a space: you, your SuperAgent or a Bot.
_Avoid_: member (when you mean anyone in the space), user

**Report level**:
How much of a space's activity your SuperAgent brings to your default Space: everything, results and things for you to
see (the default), or decisions only. The default Space itself has none.
_Avoid_: notification level, verbosity

**Instructions**:
The goal and rules of a space that its lead Bot and members follow.
_Avoid_: system prompt, description

**Space notes**:
The background, progress and decisions of one space's matter.
_Avoid_: space memory

### Agents

**SuperAgent**:
Your personal agent and the one you talk to by default. It leads your default Space: it understands what you ask, hands
work to Bots and sums up the results. It also represents you in the other spaces and coordinates across them.
_Avoid_: main bot, assistant, orchestrator

**Bot**:
A professional role, such as Researcher or Writer, that keeps an agent focused on one domain and builds up its own
memory as it works.
_Avoid_: agent (in the app), assistant, persona

**Preset**:
What a Bot is made of underneath: persona, instructions, tools and skills. The word for code and these docs; the app
says Bot.
_Avoid_: template, profile

**Lead Bot**:
The Bot that leads a space other than the default one: it splits the work, assigns it to members and answers for the
result.
_Avoid_: host Bot, owner Bot, manager

**Member Bot**:
A Bot working in a space under the lead Bot, added by you or by the lead Bot.
_Avoid_: worker, subagent (in the app)

**General Bot**:
The built-in Bot that leads a space when no other lead is chosen.
_Avoid_: default agent

**Bot roster**:
The list of every built-in and custom Bot. Built-in Bots can be copied but not deleted.
_Avoid_: agent store, marketplace

**Agent Card**:
A short public profile of an agent: what it does, its specialties with examples, what it accepts and returns, and which
accounts it needs. Every Bot, every space and your SuperAgent has one; your SuperAgent's is also the default Space's.
_Avoid_: profile, manifest

**Specialty**:
A kind of work a Bot or a space is good at, shown on its Agent Card with examples and used to pick who gets a task.
_Avoid_: skill (that word is taken, below)

**Capabilities**:
The tools, MCP servers and connected apps a Bot may use. A Bot's preset brings its own; a space can add more for its
members and can narrow what they reach.
_Avoid_: permissions, plugins (in the app)

**Skill**:
Written know-how an agent follows, such as a release checklist. Can come with a Bot's preset or be added to a space.
_Avoid_: specialty (above)

### Work and results

**Task**:
One piece of work that the lead of a space hands to a Bot, or does itself with its members because what you asked takes
more than an answer. You see who is doing it, how far it has got and the result, not the
reasoning behind it.
_Avoid_: ticket, job, work item

**Task board**:
A space's shared list of the work its members split among themselves, with who owns each item and what it waits on.
It is not shown as tasks.
_Avoid_: kanban

**Handoff**:
One Bot passing work or material to another. Shown folded into one line in the space.

**Activity log**:
Every step that the lead of a space took, and every permission you gave it, the latest first. A step is one thing done, such as
a search or a file written. Shown in the app as "Activity".
_Avoid_: history, trace, tool calls

**Decision**:
A question for you to answer, or an action for you to approve. Only the lead of a space can raise one; it stays until
you answer or its task ends. Shown in the app as "Needs you".
_Avoid_: attention, approval (for the whole idea), alert

**Rejected**:
The end state of a task a Bot handed back because it is outside the Bot's field.
_Avoid_: declined, refused

**Deliverable**:
Something made for you to see or use: a document, web page, spreadsheet, slide deck, image, file or published link.
Handed over by the lead of a space, and kept with every version.
_Avoid_: output, result, artifact (in the app)

**Artifact**:
Anything a task produces, whether it goes to you or to another agent. A deliverable is an artifact handed to you;
artifacts passed between Bots stay with their task. Used in the protocol and in code, never in the app.

**Version**:
A saved copy of a deliverable, made each time it is handed over.

### Memory and timing

**Memory**:
What agents keep of what they learn, in three kinds: about you (your SuperAgent's), a role's experience (each Bot's),
and one matter's space notes (each space's but the default one's). You can view, edit and delete all of it.
_Avoid_: history, context

**Schedule**:
A rule that has a space do something at a set time or on repeat. The result arrives as a message in that space.
_Avoid_: cron, routine, reminder

**Main folder, extra folders**:
Folders on the host's machine that a space works in: one main folder and any number of extra ones. The default Space
has none. A connected GitHub repository is one of them.
_Avoid_: workspace, project directory

### System

**Device**:
A phone, computer or browser running DSH Shell and paired with a computer of yours.

**Pairing code**:
What your host shows to add a device. It works once and for a few minutes, as a QR code to scan in DSH Shell or as text
to paste there.
_Avoid_: pairing link, invitation, short code

**Host**:
The part of DSH Shell on the computer that has dsh. It talks to dsh and passes everything on to your devices; it runs no
agents and stores no data of its own. The word for code and these docs, as in link; the app says "this computer" and
"your computers".
_Avoid_: server, backend, daemon

**dsh-shell**:
The program that is the host on a computer without a screen, run from the command line or by systemd.
_Avoid_: DSH Shell server, agent

**App**:
DSH Shell on one of your devices.
_Avoid_: client (in user-facing text), frontend

**dsh plugin**:
Our plugin inside your dsh. It holds the SuperAgent, the Bot roster, spaces, tasks, decisions, deliverables, memory and
schedules.
_Avoid_: extension, add-on

**DSH protocol**:
The messages the host and the apps exchange over link.
_Avoid_: API (alone), RPC

**Push relay**:
Our service that sends notifications to phones. Notifications carry no content; the app fetches the details from your
host.

**Push token**:
The code a phone uses to receive notifications. Deleted when the device is unpaired.

**Permission tier**:
How much a space's agents may do without asking you: read only, ask me (the default), auto review, or full access.
_Avoid_: mode, trust level

## Relationships

- A person has exactly one **SuperAgent**, one **Default Space** and any number of other **Spaces**, and many
  **Devices**; each device has at most one **Push token**.
- A **Space** has one **Lead** and holds many messages, **Tasks**, **Deliverables** and **Schedules**.
- The **Default Space** has the **SuperAgent** as its lead and no **Member Bots**: the SuperAgent hands work to any Bot
  of the **Bot roster**. Every other space has a **Lead Bot** and any number of member Bots.
- A **Bot** can be in many spaces. A space never changes a Bot's domain.
- A **Task** is done by one **Bot** or the **SuperAgent**, belongs to one space, and can raise any number of
  **Decisions**. A decision always belongs to a task.
- A **Task** produces **Artifacts**; the one a lead hands to you becomes a **Deliverable**, and each handover adds a
  **Version**.
- **Decisions** and **Deliverables** come only from a space's **Lead**. Member Bots pass what they need from you, and
  what they make, to their lead Bot.
- **Spaces** talk to each other only by messages: posting in the other space or @-mentioning it. The other space's lead
  Bot answers. The default Space takes no messages from other spaces; the SuperAgent brings there what they have for
  you, and hears their answers when it has written to them.
- Every **Bot**, every **Space** (fronted by its lead Bot) and the **SuperAgent** has one **Agent Card**. Work between
  cards is a **Task**; work inside a space's card stays on its **Task board**.
