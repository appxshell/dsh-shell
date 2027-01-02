# Interaction

This page puts the domain model on screen: how each platform navigates, what each place looks like, the key flows, and
the screens with the protocol methods behind them. The principles are the ones in [product.md](product.md#the-six-places).

Navigation, spaces, tasks, deliverables, Bots and the key flows are decided (2026-12-21; one kind of place, the space,
2026-12-26; deliverables above the list of spaces and opened in the middle, and a button that stops a task, 2027-01-02).
The screen-by-screen specification at the end is proposed.

## Navigation

- **Phone**: four tabs at the bottom: Chat (the default Space), Tasks, Spaces (all others), Deliverables. Chat is the
  home screen. Tasks carries a badge counting what waits on you. The Bot roster and settings, used less, sit in the menu
  under the avatar at the top left.
- **Desktop and web**: a left sidebar with Chat, tasks, deliverables, the list of the other spaces and Bots, and
  settings at the bottom; a space turns bold on new messages and gets a dot when something waits on you. The middle is
  the current space, or a deliverable that you opened; the right is the space's panel: tasks, deliverables, members,
  notes, folders, schedules. A narrow web window switches to the phone layout.
- **Desktop menu bar or tray**: an icon shows whether the host is online and how many decisions wait; it can answer
  the newest one directly.

- **The default Space's name** is Chat wherever the app names a space, such as on a task card or in a filter.

## Spaces

Every space has the same screen. The default one shows less, because it has no members, report level, notes, folders or
skills of its own ([why](domain.md#the-default-space)).

- **Status line**: next to the lead's avatar at the top, what it is doing now ("Looking up visa rules"); tapping it
  opens the activity log of every step it took and every permission you gave.
- **Timeline**: five kinds of item: what people and Bots say; task cards (who is on it, how far); deliverable cards
  with a preview; messages from other spaces, marked with where they came from; and handoffs between Bots, folded to
  one line by default ("Researcher passed the notes to Writer").
- **Decisions** appear in the space as cards only you can see, answerable in place. The same card is under Needs you on
  the tasks page; answering in one place closes both.
- **Composer**: type, @-mention a Bot or another space, attach files. A message that mentions no one goes to the space's
  lead. In the default Space, mentioning a Bot has the SuperAgent hand it the work.
- **Top bar**: the space's name, member avatars and report level. More holds notes, folders, schedules and the space's
  skills.
- **Members**: tapping the avatars opens the member list with the lead Bot first; Bots can be added (the plugin
  dispatches them) and removed.

## Tasks

Tasks, decisions and schedules share one page, so what needs you is in one place. Deliverables have a tab of their own.

- **Three tabs**: All, Needs you, Scheduled. Finished tasks fold at the bottom. Filter by space.
- **Task card**: one card is one agent at work and the thing it is doing: a name people understand, which Bot, which
  space, its state (working, needs you, finished) and progress. The task's decisions hang on the card and can be
  answered there; a card that handed over a deliverable shows its preview.
- **Approvals**: allowed this once, or refused, with what the action would do shown before you answer. To be asked less,
  you raise the space's [permission tier](plugin.md#permission-tiers). dsh takes no answer in between, so these two stand
  in place of the four first decided ([domain](domain.md#a-decision-from-raised-to-handled)).
- **Details**: a summary timeline: taken on, handoffs, questions, result and deliverables; no reasoning or tool calls.
  Below it, a composer talks directly to the Bot doing the task.
- **Stop or change**: Go to space returns to the space with a reference to the task in the composer. Changing who does
  it, stopping or changing direction is said to the lead Bot or the SuperAgent there. A button on the task stops it too.
- **Notifications** open the card directly; once answered, the card closes and the task carries on in its space.

## Deliverables

- Newest first; filter by space and kind (document, page, sheet, image, file).
- Opening one shows a preview, a version switcher, and which task it came from; Ask for changes returns to the space
  with a reference to it; it can be downloaded.
- Sharing with others and exporting come later.

## Bots

- The roster lists built-in and custom Bots, each with what it covers, its specialties and the spaces it is in.
- Opening a Bot shows its memory, capabilities and skills, all editable.
- A new Bot starts by asking the SuperAgent ("Make me a bookkeeping Bot"); it drafts, you confirm. The form only edits.

## Key flows

1. **First use (desktop)**: install the app → it looks for dsh and, if missing, shows one install command → enter an API
   key → the app starts dsh → the default Space opens with a greeting and a few one-tap examples → pair
   the phone: install DSH Shell there and scan the pairing code that the settings show; a device that can't scan gets
   the same code as text to paste.
2. **Ask for something**: "Look up next week's visa rules for Tokyo and put them on one page" → the SuperAgent says
   how it will go about it and a task card appears → when Researcher finishes, the card turns finished and a
   deliverable card appears → tap to preview.
3. **Open a space**: the SuperAgent sees an ongoing matter and asks "Open a space for this?", or you tap New in the
   spaces list → a name and what it is for; the lead Bot is optional (the General Bot if none), folders optional →
   the lead Bot posts first with how it will split the work → you can step in or @-mention a member at any time.
4. **Answer a decision on the phone**: a content-free notification → it opens the card on the tasks page → read and tap
   an answer → the task carries on and the card in the space closes too.
5. **Across spaces**: in space A, @-mention space B → B's lead Bot takes it, both sides see the exchange; past a
   limit of round trips, it stops and goes to the SuperAgent to ask you.
6. **Change a deliverable**: Ask for changes → back in the space with a reference to it, say what to change → the lead
   Bot hands out the work and a new version appears in deliverables.

## Notices and failures

- Two kinds of notification only: a new decision (notified once) and a result the report level says you should hear;
  neither carries content.
- Every device shows the same spaces and decisions; answering on one closes it on the others.
- When the host is offline, every app shows "Host offline" at the top and can show what it cached; nothing can be
  sent (decided).

## Screens

Proposed. Every screen, what it holds, and the [protocol](protocol.md) methods behind it. A clickable phone
prototype covers each of them; the desktop layout follows once the phone is agreed.

| Screen         | What it holds                                                                                                                                                                                             | Protocol methods                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Chat           | The default Space, on the space screen: the SuperAgent's status line (opens the activity log); messages, task cards, decision cards (only you see them, answer in place), deliverable cards; the composer | `ListSpaceTimeline`, `SendMessage`, `Sync`             |
| Activity log   | Every step the SuperAgent took and every permission you gave, newest first                                                                                                                                | `ListSpaceActivity`                                    |
| Tasks          | All, Needs you, Scheduled; each card's name, Bot, space, state and progress; finished ones folded at the bottom; the tab badge counts Needs you                                                           | `ListTasks`, `ListSchedules`                           |
| Task details   | The summary timeline (taken on, handoffs, questions, result); a composer to the Bot at work; Go to space                                                                                                  | `GetTask`, `CancelTask`, `SendMessage`                 |
| Spaces         | Every space but the default one: its lead Bot, member count, and marks for new messages or something waiting; New space                                                                                   | `ListSpaces`, `CreateSpace` (built)                    |
| Space          | The lead Bot's status line, members' messages, folded handoffs, messages from other spaces, deliverable cards; members and report level on top                                                            | `ListSpaceTimeline`, `SendMessage`                     |
| Space settings | In the order of a space's contents: instructions, members, folders and GitHub repositories, skills, MCP servers and connectors, schedules, task board and notes, report level, permissions, Agent Card    | `GetSpace`, `UpdateSpace`, `AddMember`, `RemoveMember` |
| Deliverables   | Filters by kind, newest first; each row's kind, version and space                                                                                                                                         | `ListDeliverables`                                     |
| Preview        | Version switcher, which task it came from, Ask for changes, Download                                                                                                                                      | `RenderPreview`, `OpenFile`                            |
| Bot roster     | Each Bot's specialties; New Bot (asks the SuperAgent)                                                                                                                                                     | `ListAgentCards`                                       |
| Bot            | What it covers, specialties with examples, accounts it needs, the spaces it is in, its memory, Edit                                                                                                       | `GetAgentCard`, `ListMemory`, `SaveBot`                |
| Settings       | Default permission tier (four tiers), devices and pairing (drawn by DSH on link's calls), memory, notifications, host status                                                                              | `RegisterPush`, `GetHostInfo`, the memory methods      |

### What is built

**The app's places**, on every platform ([Navigation](#navigation)):

- **Phone, and a window narrower than 720 points**: the four tabs, drawn by the system on a phone. The badge counts what waits for
  the person; a dot is for something new in Chat or in another space. The tabs are away while something is open
  over a place, and while the keyboard is up. Each place keeps what is open in it.
- **Desktop**: the sidebar, with the other spaces as a list of their own under Chat, tasks and deliverables, so that a long one
  scrolls and the places stay. A space is bold once somebody has said something there since the person looked, also
  while the app was closed, and has a dot while something waits.
- **The space's panel** is beside it from 1080 points on, and can be put away. In a narrower window the same is a page over the space, from
  the same button. So far it has the space's tasks, its deliverables and the way to its notes and to its tools and skills. A deliverable opens in
  the middle and not in the panel, which is too narrow for a page or a table.
- **Settings** lie over the place where the person is, from the bottom of the sidebar or, without one, the button at the top left. That button is
  in place of the avatar: a menu is worth it once it has more than settings in it. In the settings are the computers and pairing with
  another, the code for the person's other devices, the model key and the app itself. Back returns to where the person was.
- **Keyboard**, with Cmd or Ctrl: 1 to 3 for Chat, tasks and deliverables, comma for settings; Escape goes back. On a
  desktop the composer has the focus when a space opens.
- **How the computer stands** is under Settings in the sidebar, and one line at the top of every page when it can't be reached or something is
  missing, with what the person can do about it.
- **Tasks**: All and Needs you, and by space; what waits first, then what is under way, with what its Bot is at, and what has ended folded. A
  task opens its [details](#task-details-and-activity).
  Scheduled has what is done at set times. Bots have no place of their own until there is something in it.

An empty Chat greets, says what it is for and offers four things to tap, which go into the composer and not out. Every
other empty place says what will be there. What was typed and not sent stays in its space while the app is open.

Of the space screen, one for every space: the timeline with what you and the lead say, earlier pages as you scroll up,
the lead's answer as it comes, a composer that is off while the host or dsh can't be reached, and one line at the top
with what matters most of: what is wrong, a task that waits for you, and what the lead or a Bot is doing. What waits for
your decision is a card after the last message, and under its task on the list of tasks: a question with its options and
room for your own words, or an action: what it does and why, in the words of who asks, how far it could reach,
in ours, and the whole command, with everything else it would run with one press away. Return sends. What the lead hands over is a
card with the files, each of which opens in the version that it was then. A task is a card where it was taken on, with its Bot and what the Bot is at. What a lead
hands to a member, and what comes back, is one line that opens to what was said with it. To come: mentions and files.
What passes between two spaces is in both, with who wrote it and from or to which space over it; you can't @-mention a space
yet, but you can tell its lead or the SuperAgent to write to it. What the SuperAgent passes on for you has your own words ahead
of it, set apart, so that you see what was taken as said by you.
Once answered, a decision stays among the messages as what was asked with what you said.

#### Task details and activity

- **Where**: a page on a phone and from the tasks page; beside the conversation, in the space's panel, when it is opened from a space in a
  window with room for it. So is the activity log.
- **Details** have the title, the state, who does it, since when and what they are at; then the story as it was told, with what was
  handed out folded to a line, decisions to answer in place, and the result, or why it failed.
- **The composer** under them speaks to the Bot at work, which hears it at its next step. Once the Bot has ended, the same composer
  has it go on, and the page goes on with the new task. What a lead did itself has none after its end: that is said in the space.
- **Stop** is a button, besides telling the lead. Pressing it is the same word, which the plugin carries out at once, because a lead that is busy
  or waits for an answer wouldn't hear it in time. It asks first and says what stays. The lead is told that you stopped it.
- **Go to the Space** puts the task's title in the space's composer, for you to go on from.
- **The line at the top of a space** says what the lead is at ("Searching the web: visa rules"), or that it has nothing to do, and
  opens the activity log. While something waits for you it says that, and brings you there.
- **The activity log** has each step in plain words, with what it was about and when, whether it came to nothing, and what you allowed or refused,
  the latest first. Steps of the Bots aren't in it; what was handed to them and that it came back is. It is also under About this Space.

A new space, from the plus over the list of spaces: its name and what it is for, which is all it takes. Who leads it, who else is there
from the start and which folders it works in are one press away, for whoever wants to say it; otherwise the General Bot leads, brings in
others when it needs them, and has no folders of yours. The space opens as soon as it is made, with what you wrote as your first message and its
lead at work on it. On the host's computer you pick folders with the system's own dialog; on any other device, from the names of those that
spaces work in already, and the page says where to go for others. When it can't be made, the page says why and keeps what you typed.

A space's settings, from the panel of every space but the default one: its name, who works there, its folders, its MCP
servers, called tools, and its skills. A press on a Bot puts it in or takes it out at once, and the page says that taking one out stops its work there. A
folder goes after a question that says it stays on the computer. From another device you add only folders that other spaces have. Who leads stays.

Adding tools takes a name, a program or an address, and keys, which are typed hidden. Before the button that adds them, the page
says in plain words what that does: it runs someone else's program on your computer, which can do what you can there, or it sends
what is worked on to someone else's service. You are asked before each use, unless you say that the tools only look things up.
It is tried at once, and when it doesn't work, the page says why and keeps what you typed. On a device that isn't the host's computer
there is no program to add, and the page says where there is. A skill is a name, when to use it, and what to do. Either is removed after
a question. To come: changing a server without adding it again, whether it runs now, and the rest of a space's settings.

Putting a space away is the last thing on that page, after a question that says what stops. What it does at set times is paused, and stays so until the person lets it go on. The space then folds under "Put away", below
the others. It opens as before, with everything that was said and made in it; in place of the composer there is a line that says so and a button
that opens the space again. Deleting one isn't offered: dsh's own interface does that.

What is done at set times is under Tasks, Scheduled: in plain words how often and when, when it is next, and a switch that pauses it.
What is over is folded below. One opens to what it is called, what to do and when, and can be done now or deleted there. The person
adds one with the same form or by asking in the conversation, and a space has its own in its panel. The form has once, every day,
every week and every month. A rule that an agent made and the form has no fields for stays as it is until the person picks another.
When one is due, its instruction is in the conversation as something that the person said, with "Scheduled by you" above it.

What is remembered is in the settings, under Memory: first what the SuperAgent knows about the person, each entry of which opens to be corrected or
deleted, then what each Bot has learned and the notes of each space, which have a page each. The notes are also in the panel
of their space. The person can add an entry anywhere. One is deleted at once, and all of them together after a question. Nobody is told in
the conversation that something was remembered, as that would come between what is said.

Of the deliverables: the newest first, which a space and a kind narrow. A
deliverable shows its preview, its versions, the task it came from and when. Ask for changes opens its space with the
deliverable's name and version in the composer, for you to go on from. Download asks where to save, on a desktop; phones have no place for it
until the app uses their share sheet. What can't be previewed says so and can still be downloaded. How each kind shows, and what keeps a page that an agent made from doing harm,
is in [protocol.md](protocol.md#deliverables).

One thing differs from the space screen above until there is a cache: what was read stays while the app is open and no longer.

### Setting up dsh

Built. A desktop first asks whose dsh the person uses: this computer's, or that of another, which it pairs with. A phone
starts with pairing. On a computer that is to be used here the whole window then leads through three steps, one at a time: DeepSeek
Harness, our plugin in it, and a model key. Each says why it is needed.

- **What the person installs** is a command to copy, or a link for Node.js. The app looks every few seconds and goes on to the
  next step by itself.
- **What the app does** waits for a press: Add the plugin, or Update the plugin where there is another version. It says
  what that changes.
- **The model key** is typed or pasted into a hidden field. The step says that the person's DeepSeek account pays, and that web
  searches are billed apart from the model. A key that isn't taken stays in the field, with why. Later it can be changed on
  the same page.
- **Not now** is at every step. It changes nothing, opens the app and leaves the line at the top with the way to go on.
- **Ready** opens Chat with its greeting and examples. What is missing later is said in that line, and doesn't take over
  the window.

### The menu bar or tray

Built, on a computer whose app is the host. Tried on Linux; macOS and Windows are unverified.

- **The icon** is the product's mark, pale while dsh isn't ready. Beside it macOS shows how many tasks wait for the person.
  Its menu says how this computer stands and how many wait, opens the window and quits. Answering the newest decision from
  there is to come.
- **Closing the window** hides it, with everything in it as it was. The icon, the Dock or opening the app again brings it
  back. An app that isn't the host has nothing to go on with: it ends with its window, but on macOS stays in the Dock.
- **Quitting** asks first when a task is being worked on or a lead is answering, from wherever it is chosen. A question
  that the lead no longer waits for doesn't count: it can still be answered after the next start.
- **Opening at login** is a switch in the settings, under "This app", and off until the person turns it on. The system keeps the
  setting. The window opens with the app, since the system doesn't tell an app that it was opened at login.
- **GNOME shows no tray** without an extension. The app says that opening it again brings the window back, and has a button to
  quit.

### Style

- Follows ui.xshell and the App X Shell brand: paper as the background, raised surfaces for cards, ink and muted ink for
  text, hairlines for borders.
- DSH blue (`#4D6BFE`) is for graphics only: the bar under the current tab, status dots, deliverable icons. It is too
  light for small text; text and primary buttons are ink.
- Type, sizes, corner radii and spacing come from ui.xshell and each platform. Touch targets are at least 44 points.

### States every screen has

- **First load**: cached content first; placeholder bars when there is no cache, never a spinner.
- **Empty**: one sentence and one tappable starting point ("Documents and pages your Bots hand over appear here").
- **Host offline**: a bar at the top; cached content readable; the composer, answers and New disabled.
- **dsh unavailable**: the host is online but dsh is not; read-only like offline, and the text says which side it is.
- **Version mismatch**: an app older than the host is read-only and asks for an update; a plugin older than the
  host is offered an upgrade in settings.
- **Failure**: said where it happened, with the next step ("Not sent. Tap to retry.").

### Desktop and web

The three columns from [Navigation](#navigation): sidebar, space, space panel. What the phone opens as a second screen
(task details, space settings) opens in the space panel on the desktop. A deliverable opens in the middle, because the
panel is too narrow for a page or a table.

### Open questions

1. **Components**: which ui.xshell components each screen uses, settled against ui.xshell's list; whether the missing
   ones (the task card, the decision card) are built here or in ui.xshell.
2. **Activity log granularity**: what counts as one step. Built: [each use of a tool](../reference/protocol.md#what-a-lead-did); whether
   some belong together is decided after watching real runs.
