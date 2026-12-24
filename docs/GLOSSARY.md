# DSH Shell

DSH Shell is a personal agent for everyday people. You talk to your SuperAgent; it answers, hands work to Bots, or
opens a Space where a lead Bot runs a small team. These are the words the product, the code and these docs use.
Product names (DSH Shell, SuperAgent, Bot, Space) stay in English in Chinese text too.

## Language

### Rooms

**Room**:
A place where messages are posted. A conversation and a space are both rooms; they differ only in who is in them.
_Avoid_: session, thread, chat (except as the phone tab label)

**Conversation**:
The private room between you and your SuperAgent. You have one, and every device shows the same one.
_Avoid_: main chat, session

**Space**:
A group room for one ongoing matter, where you, your SuperAgent and several Bots can post, and one lead Bot runs the
work.
_Avoid_: channel, workspace, project, team

**Participant**:
Anyone who can post in a room: you, your SuperAgent or a Bot.
_Avoid_: member (when you mean anyone in the room), user

**Report level**:
How much of a space's activity your SuperAgent brings back to your conversation: everything, results and things for
you to see (the default), or decisions only.
_Avoid_: notification level, verbosity

**Instructions**:
The goal and rules of a space that its lead Bot and members follow.
_Avoid_: system prompt, description

**Space notes**:
The background, progress and decisions of one space's matter.
_Avoid_: space memory

### Agents

**SuperAgent**:
Your personal agent and the one you talk to by default. It understands what you ask, hands work to Bots, sums up the
results, represents you in spaces and coordinates across them.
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
The Bot that runs a space: it splits the work, assigns it to members, answers for the result, and is the only one in
the space that can raise a decision.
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
A short public profile of an agent: what it does, its specialties with examples, what it accepts and returns, and
which accounts it needs. Every Bot, every space and your SuperAgent has one.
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
One piece of work handed out by your SuperAgent or a lead Bot. You see who is doing it, how far it has got and the
result, not the reasoning behind it.
_Avoid_: ticket, job, work item

**Task board**:
A space's shared list of the work its members split among themselves, with who owns each item and what it waits on.
It is not shown as tasks.
_Avoid_: kanban

**Handoff**:
One Bot passing work or material to another. Shown folded into one line in the room.

**Decision**:
A question for you to answer, or an action for you to approve. Only your SuperAgent or a lead Bot can raise one; it
stays until you answer or its task ends. Shown in the app as "Needs you".
_Avoid_: attention, approval (for the whole idea), alert

**Rejected**:
The end state of a task a Bot handed back because it is outside the Bot's field.
_Avoid_: declined, refused

**Deliverable**:
Something made for you to see or use: a document, web page, spreadsheet, slide deck, image, file or published link.
Handed over by your SuperAgent or a lead Bot, and kept with every version.
_Avoid_: output, result, artifact (in the app)

**Artifact**:
Anything a task produces, whether it goes to you or to another agent. A deliverable is an artifact handed to you;
artifacts passed between Bots stay with their task. Used in the protocol and in code, never in the app.

**Version**:
A saved copy of a deliverable, made each time it is handed over.

### Memory and timing

**Memory**:
What is kept from one conversation to the next, in three kinds: about you (your SuperAgent's), a role's experience
(each Bot's), and one matter's space notes (each space's). You can view, edit and delete all of it.
_Avoid_: history, context

**Schedule**:
A rule that has a conversation or a space do something at a set time or on repeat. The result arrives as a message in
that room.
_Avoid_: cron, routine, reminder

**Main folder, extra folders**:
Folders on the server's machine that a space works in: one main folder and any number of extra ones. A connected
GitHub repository is one of them.
_Avoid_: workspace, project directory

### System

**Device**:
A phone, computer or browser running DSH Shell and paired with your server.

**Pairing link, pairing page**:
What your server offers to add a device: a web link that works once and for a few minutes, shown as a QR code to scan
and as text to paste. The page is what the link opens on a phone where DSH Shell doesn't open.
_Avoid_: deep link, pairing code

**Server**:
The DSH program on your computer or Linux machine. It talks to dsh and passes everything on to your devices; it runs
no agents and stores no data of its own.
_Avoid_: host service, backend, daemon

**App**:
DSH Shell on one of your devices.
_Avoid_: client (in user-facing text), frontend

**dsh plugin**:
Our plugin inside your dsh. It holds the SuperAgent, the Bot roster, rooms, tasks, decisions, deliverables, memory
and schedules.
_Avoid_: extension, add-on

**DSH protocol**:
The messages the server and the apps exchange over link.
_Avoid_: API (alone), RPC

**Push relay**:
Our service that sends notifications to phones. Notifications carry no content; the app fetches the details from your
server.

**Push token**:
The code a phone uses to receive notifications. Deleted when the device is unpaired.

**Permission tier**:
How much a room's agents may do without asking you: read only, ask me (the default), auto review, or full access.
_Avoid_: mode, trust level

## Relationships

- A person has exactly one **SuperAgent** and one **Conversation**, many **Spaces**, and many **Devices**; each device
  has at most one **Push token**.
- A **Space** has one **Lead Bot** and any number of **Member Bots**; a **Bot** can be in many spaces. A space never
  changes a Bot's domain.
- A **Room** holds many messages, **Tasks**, **Deliverables** and **Schedules**.
- A **Task** is done by one **Bot**, belongs to one room, and can raise any number of **Decisions**. A decision can
  also belong to the conversation itself.
- A **Task** produces **Artifacts**; the one your SuperAgent or a lead Bot hands to you becomes a **Deliverable**, and
  each handover adds a **Version**.
- **Decisions** and **Deliverables** come only from your **SuperAgent** (in the conversation) or a **Lead Bot** (in a
  space). Member Bots pass what they need from you, and what they make, to the lead Bot.
- **Spaces** talk to each other only by messages: posting in the other space's room or @-mentioning it. The other
  space's lead Bot answers.
- Every **Bot**, every **Space** (fronted by its lead Bot) and the **SuperAgent** has one **Agent Card**. Work between
  cards is a **Task**; work inside a space's card stays on its **Task board**.
