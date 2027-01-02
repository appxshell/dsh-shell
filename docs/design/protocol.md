# DSH protocol: what is to come

The messages between the apps and the host, carried over link. What the protocol can do now, to read spaces, tasks,
decisions and deliverables and to follow their changes, is in [reference/protocol.md](../reference/protocol.md); this page
has the principles, and the draft of the rest. A method moves there when it is implemented. That the protocol follows
A2A v1.0 (the official `a2a.proto`, package `lf.a2a.v1`), and that the plugin implements most of it, are decided; the
rest is proposed. What comes first (decided 2027-01-02, [plan](plan.md#m0)): `SendMessage` and `ListSpaceTimeline`, then
answering decisions, then `OpenFile`.

## Principles

- **A2A where A2A fits**: tasks, messages, artifacts, task states and Agent Cards use A2A's types and state names, not
  new ones.
- **Extensions for what A2A lacks**: spaces, who is speaking, deliverable versions, decisions, memory, schedules and the
  roster are each an extension with its own URI, on the `metadata` and `extensions` A2A leaves for them.
- **One description, both sides**: written in proto beside `a2a.proto`; the host's Rust types are generated with
  prost, the app's TypeScript with Buf's generator. The wire carries proto JSON with enum names
  (`TASK_STATE_WORKING`), as A2A does.
- **Only link**: file contents also go over link in chunks; the host opens no port. What link carries is HTTP
  requests.

## Addressing

- **Card** (to come): A2A's `tenant` field already puts several agents behind one address; it names the card: `superagent`,
  `space/<id>`, `bot/<id>`. The default Space is reached through the SuperAgent's card, `superagent`.
- **Space**: A2A's `context_id` is the space's id. The default Space's is always `default`, so an app can open it before
  it has read the list; every other space gets an id when it is created.
- **Task**: A2A's `task_id`. Only work between cards is a task: what you ask for in a space is a task of the space's
  card, once it takes more than an answer; what the SuperAgent hands to a Bot is a task of that Bot's card. Work members split on a space's task board
  stays inside, appearing only as progress on the task.

## Objects still to come

What `Space`, `TaskDetails`, `Decision` and `Deliverable` hold already is in the
[reference](../reference/protocol.md#messages).

| Object            | From A2A                                                     | To be added by DSH                                                                                 |
| ----------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Agent Card        | `AgentCard`; specialties are its `skills`, with examples     | The roster extension: what it covers, accounts it needs, built-in or custom                        |
| Space             | `context_id`                                                 | Report level, folders                                                                              |
| Message           | `Message`; `role` is only `USER` or `AGENT`                  | `Participant` in `metadata["dsh.participant"]`: you, the SuperAgent or which Bot; who is mentioned |
| Task              | `Task` and `TaskStatus`, all nine states                     | A progress summary                                                                                 |
| Deliverable       | `Artifact`                                                   | How to preview it. By whom isn't needed: it is the lead of its space                               |
| Decision          | `AUTH_REQUIRED`, for signing in to or authorising an account | A sign-in as the third kind; attached deliverables                                                 |
| Handoff           | A `Message` between Bots                                     | Marked as a handoff in `metadata`; the app folds it to one line                                    |
| Memory, schedules | Nothing                                                      | The memory and schedules extensions                                                                |

## Methods still to come

| Method                                                    | From                          | Does                                                                                                              | Used by           |
| --------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------- |
| `SendMessage`                                             | A2A                           | Speak in a space; with a `task_id`, answer that task's decision. A message with the same `message_id` counts once | Space, task card  |
| `CancelTask`                                              | A2A                           | Stop a task                                                                                                       | Space             |
| `SubscribeToTask`                                         | A2A                           | Follow a task's progress                                                                                          | Task details      |
| `GetAgentCard`, `ListAgentCards`                          | A2A; the list is an extension | Read cards                                                                                                        | Bot roster        |
| `ListSpaceTimeline`                                       | spaces                        | Timeline pages                                                                                                    | Space             |
| `CreateSpace`, `UpdateSpace`, `AddMember`, `RemoveMember` | spaces                        | Create a space, change its lead, add and remove members, attach folders                                           | Space             |
| `OpenFile`, `RenderPreview`                               | deliverables                  | Downloads, Office previews                                                                                        | Deliverables      |
| `ListMemory`, `EditMemory`, `DeleteMemory`                | memory                        | View, edit and delete the three memories                                                                          | Settings          |
| `ListSchedules`, `CreateSchedule`, `UpdateSchedule`       | schedules                     | Schedules                                                                                                         | Tasks (Scheduled) |
| `DraftBot`, `SaveBot`, `ArchiveBot`                       | roster                        | The SuperAgent drafts a new Bot; the form only edits                                                              | Bot roster        |
| `RegisterPush`, `GetHostInfo`                             | system                        | Push tokens, host status and version                                                                              | Settings          |

`UpdateSpace`, `AddMember` and `RemoveMember` refuse the default Space with A2A's `UnsupportedOperationError`: its lead
is always the SuperAgent, and it has no members or folders. A method that deletes or archives a space will refuse it
too.

## Events

Each device opens one `Sync` stream when it connects. Built so far: the plugin's versions, then every task and space
that changes, whole; a device that lost the stream reads the lists again. To come: messages, memory, schedules,
host status and a space that is gone, because its session can be deleted in dsh, in it, and a rising sequence number on each frame, so that a device resumes from the last one it has. When
it has been away too long, it still reads everything once and then follows the stream.

## Decisions

- When the SuperAgent or a lead Bot raises one, its task enters `INPUT_REQUIRED` (built), or `AUTH_REQUIRED` for
  signing in to or authorising an account.
- Answering is a message to that task; the task returns to `WORKING`. When the task ends, the decision is withdrawn.
- A question stays open after the agent has stopped waiting for it
  ([two minutes](plugin.md#key-flows), decided 2027-01-02): the task stays `INPUT_REQUIRED` until you answer, whatever the
  agent does meanwhile.
- An approval has two answers, allow this once and refuse, as upstream does. Being asked less is a change of the space's
  permission tier.
- Needs you on the tasks page is `ListTasks` filtered by these two states; notifications fire on them too.

## Deliverables

- File contents are never in messages. A device fetches the `dsh-file:` address of a `Part` in chunks with `OpenFile`,
  over link.
- Previews: Office files through `RenderPreview`, pages in the app's sandboxed window, images directly, anything else
  downloads.

## Extensions

What exists is in `protocol/proto/dsh.proto`. A first draft of what is to come:

```proto
// Who is speaking: Message.metadata["dsh.participant"]
message Participant {
  enum Kind { KIND_UNSPECIFIED = 0; KIND_HUMAN = 1; KIND_SUPERAGENT = 2; KIND_BOT = 3; }
  Kind kind = 1;
  string bot_id = 2;        // when kind is BOT
  string display_name = 3;
}

// To be added to Space. The default Space has neither.
enum ReportLevel { REPORT_LEVEL_UNSPECIFIED = 0; REPORT_LEVEL_ALL = 1; REPORT_LEVEL_RESULTS = 2; REPORT_LEVEL_DECISIONS = 3; }
ReportLevel report_level = 5;
repeated string folders = 6; // the first is the main folder

// To be added to Deliverable
enum Preview { PREVIEW_UNSPECIFIED = 0; PREVIEW_OFFICE = 1; PREVIEW_WEB = 2; PREVIEW_IMAGE = 3; PREVIEW_DOWNLOAD = 4; }
Preview preview = 5;

// To be added to Decision
KIND_SIGN_IN = 3;
repeated string deliverable_ids = 5;

// To be added to SyncFrame
int64 seq = 4;
string space_gone = 8;     // a space's id
MemoryChanged memory = 5;
ScheduleChanged schedule = 6;
HostStatus host = 7;
```

Extension URIs live under `https://dsh.xshell.app/ext/`, such as `spaces/v1` and `deliverables/v1`; a card lists the
ones it supports in `capabilities.extensions`.

## Who implements it

Decided (2026-12-22): upstream verification showed our plugin can serve methods directly.

- **The plugin implements most of the protocol**: spaces, tasks, decisions, deliverables, memory, schedules and the
  roster, as the plugin's Remote methods.
- **The host stays thin**: signs in to dsh, carries calls and the event stream onto link, resumes `Sync`, sends files
  in chunks, sends notifications. It runs no agents and stores no business data.

## Versions and errors

- The host checks the plugin's versions of the DSH protocol (`v1`) and A2A (`1.0`) when it opens `Sync` (built). A
  device and the host will do the same on connecting; an app older than the host is read-only and asks for an update.
- Errors keep A2A's names (`TaskNotCancelableError`, `UnsupportedOperationError`); DSH's own are prefixed `dsh`, such
  as the host unable to reach dsh, or the wrong plugin version.

## Open questions

1. **Who numbers `Sync`**: proposed, the plugin, stored in dsh, so a host restart keeps every device's place.
2. **Opening A2A to outside agents**: the card's `supported_interfaces` and authentication, to be designed with link.
3. **Progress summaries**: how members' split of the work becomes a task's progress, decided after watching real runs.
