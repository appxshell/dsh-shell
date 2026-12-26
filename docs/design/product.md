# Product

## Who it is for

DSH Shell is a personal agent for everyday people, not an engineering client for dsh. People don't need to know
sessions, workspaces, presets or plugins; they say what they want, see who is doing it, and decide when asked.

It differs from the official clients in purpose, not only in looks. dsh's desktop app and web UI serve developers and
are built around working folders, sessions and tool calls; DSH Shell is built around the things a person needs done,
the Bots doing them, and the moments that need the person's call.

## What it does

Decided.

- A SuperAgent is your default contact and representative: it takes a request and answers, hands it to a Bot, or opens
  a space.
- You talk with the SuperAgent in your default Space. Every other space is for one topic: a lead Bot runs it, and you
  can talk and @-mention Bots in it.
- A set of built-in professional Bots, including the General Bot, which can call each other. Each Bot keeps its own
  memory and grows into its role. The first built-in Bots are Researcher, Writer, Organizer, Calendar, Mail and the
  General Bot.
- You can make your own Bots and give Bots and spaces capabilities. Capabilities are dsh plugins; what you see is what
  a Bot can do.
- Every device: you install dsh and the DSH server on your own computer or a headless Linux machine, and DSH Shell on
  your phone, the web and other computers connects to it through link.

## What stays upstream

Decided. Sessions, agent presets, plugins and model providers keep their upstream meaning. Underneath, a Bot is a
preset. The product adds only the SuperAgent, spaces, tasks, decisions and deliverables, and adds them only through the
dsh plugin (see [domain.md](domain.md)).

## What it doesn't do

Decided.

- Fork or patch dsh, or copy the official interface.
- Build a relay or an encrypted tunnel: remote connections belong to link.
- Developer features: a terminal, a folder tree, a diff editor.
- An open plugin store in the first release. Other people joining a space has room in the model and is not in the first
  release.

## How it compares

Its shape follows two mature personal agents: Meta's
[Muse](https://about.fb.com/newsroom/introducing-muse-personal-ai-agent/) (September 2026) and Claude Duet, described
here as they appear to their users.

| Area          | Muse                                                             | Claude Duet                                                       | DSH Shell                                                                                                  |
| ------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Entry         | Messaging it like a person, in its app, WhatsApp and the web     | One main conversation, plus spaces by topic                       | The default Space with the SuperAgent, plus spaces by topic where you can talk directly                    |
| Long work     | Keeps going after the app closes; comes back on change or to ask | Longer work goes into tasks; a tasks page shows progress and asks | Tasks show only progress and results, not the process                                                      |
| Safety        | A separate agent approves every network action; asks first       | Messages and payments shown as a draft or card first              | Sensitive actions always become decisions; an activity log; no separate guard agent                        |
| Memory        | Remembers what matters; can be told to forget                    | Remembers preferences and rules; can be viewed and deleted        | Three memories: about you, each Bot's role, each space's notes; all viewable and deletable                 |
| Initiative    | Offers suggestions                                               | A morning brief and check-ins                                     | First release notifies only on results and decisions; spaces report by level; a brief comes later          |
| Specialists   | Sub-agents in the background, unseen                             | Separate tasks in the background                                  | A visible roster of Bots people recognise as roles; a lead Bot runs each space; the execution stays hidden |
| Where it runs | Meta's cloud                                                     | The cloud                                                         | Your own computer, Linux server or Docker; the server's machine has to be on                               |

What they share is what DSH Shell learns first: one entry point, hidden process with progress and results, asking
before sensitive actions, and memory you can inspect. The biggest difference is where it runs: they run in the cloud,
DSH Shell on your own machine, which is both its privacy promise and its limit ("off when the computer is off").

## The six places

Opening the app shows the default Space, where the SuperAgent is, not a list of sessions. The app has six places for the
six things people care about.

| Place        | What you see                                                                                                                    | Underneath                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Chat         | Your default Space, with only you and the SuperAgent: say something, follow up, change your mind                                | The SuperAgent's root sessions, joined end to end                                               |
| Spaces       | The other spaces, by topic: the lead Bot runs member Bots; you can talk, @-mention a Bot or another space                       | Team-mode root sessions with a shared task board; the plugin carries messages between spaces    |
| Tasks        | Each card is a Bot at work and the thing it is doing: progress, result, and any decision waiting on you; schedules are here too | Upstream subagent and team state, root-session questions and approvals, schedules; no reasoning |
| Deliverables | Documents, pages, sheets, decks, images and files made with the agents, by space, with past versions, previewable on the phone  | Files handed over with upstream `present`, versioned by the plugin, fetched over link           |
| Bots         | The roster: what each Bot covers and is good at; make Bots, add capabilities                                                    | Upstream agent presets, with their memory and capabilities                                      |
| Settings     | Model key, server and devices, memory, language and appearance                                                                  | dsh settings and credentials, plus device preferences                                           |

Principles:

- **The SuperAgent by default.** When unsure whom to ask, ask the SuperAgent; in a space, talk to the lead Bot or
  @-mention a Bot.
- **Only progress and results.** No reasoning, sub-agents or tool calls; a task card says who is on it, how far it
  has got and what came of it.
- **Interrupt only when needed.** Work reaches you only to decide, confirm or deliver; things made go to
  deliverables; spaces report at their own level.
- **No engineering words.** No session, preset or working folder in the app; a tool approval reads "This needs to do
  something on your computer. Is that OK?"
- **The phone is a full entry point.** The same steps on the phone and the desktop.
