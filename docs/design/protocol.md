# DSH protocol

The messages between the apps and the server, carried over link. It follows A2A v1.0 (the official `a2a.proto`,
package `lf.a2a.v1`); what A2A lacks is DSH's own extensions. This is M0's draft: proposed, and fields will be refined
when code is written. That it follows A2A, and that the plugin implements most of it, are decided.

When the first method is implemented, this page moves to `docs/reference/protocol.md` and becomes the one source for
it.

## Principles

- **A2A where A2A fits**: tasks, messages, artifacts, task states and Agent Cards use A2A's types and state names, not
  new ones.
- **Extensions for what A2A lacks**: rooms, who is speaking, deliverable versions, decisions, memory, schedules and the
  roster are each an extension with its own URI, on the `metadata` and `extensions` A2A leaves for them.
- **One description, both sides**: written in proto beside `a2a.proto`; the server's Rust types are generated with
  prost, the app's TypeScript with Buf's generator. The wire carries proto JSON with enum names
  (`TASK_STATE_WORKING`), as A2A does.
- **Only link**: file contents also go over link in chunks; there is no HTTP address.

## Addressing

- **Card**: A2A's `tenant` field already puts several agents behind one address; it names the card: `superagent`,
  `space/<id>`, `bot/<id>`.
- **Room**: A2A's `context_id` is the room id; the conversation and each space have one.
- **Task**: A2A's `task_id`. Only work between cards is a task: what you raise in a space is a task of the space's
  card; what the SuperAgent hands to a Bot is a task of that Bot's card. Work members split on a space's task board
  stays inside, appearing only as progress on the task.

## Objects

| Object            | From A2A                                                                                 | Added by DSH                                                                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent Card        | `AgentCard`; specialties are its `skills`, with examples                                 | The roster extension: what it covers, accounts it needs, built-in or custom                                                                                                                                                  |
| Room              | `context_id`                                                                             | The rooms extension's `Room`: kind, title, lead Bot, members, report level, folders                                                                                                                                          |
| Message           | `Message`; `role` is only `USER` or `AGENT`                                              | `Participant` in `metadata`: you, the SuperAgent or which Bot; who is mentioned                                                                                                                                              |
| Task              | `Task` and `TaskStatus`, all nine states                                                 | `TaskDetails` in `metadata["dsh.task"]`: what it is, in words people understand, and which Bot does it; to come: who handed it out, a progress summary. Its room is A2A's `context_id` (`conversation` for the conversation) |
| Artifact          | `Artifact`                                                                               | Nothing                                                                                                                                                                                                                      |
| Deliverable       | `Artifact`                                                                               | The deliverables extension's `Deliverable`: version, by whom, when, how to preview                                                                                                                                           |
| Decision          | The task enters `INPUT_REQUIRED` or `AUTH_REQUIRED`; the question is in `status.message` | The decisions extension's `Decision`: question, approval or sign-in; options; attached deliverables                                                                                                                          |
| Handoff           | A `Message` between Bots                                                                 | Marked as a handoff in `metadata`; the app folds it to one line                                                                                                                                                              |
| Memory, schedules | Nothing                                                                                  | The memory and schedules extensions                                                                                                                                                                                          |

## Methods

| Method                                                            | From                          | Does                                                                    | Used by                        |
| ----------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------- | ------------------------------ |
| `SendMessage`                                                     | A2A                           | Speak in a room; with a `task_id`, answer that task's decision          | Conversation, Space, task card |
| `GetTask`, `ListTasks`                                            | A2A                           | Read tasks; `ListTasks` without a tenant lists every room's             | Tasks                          |
| `CancelTask`                                                      | A2A                           | Stop a task                                                             | Rooms                          |
| `SubscribeToTask`                                                 | A2A                           | Follow a task's progress                                                | Task details                   |
| `GetAgentCard`, `ListAgentCards`                                  | A2A; the list is an extension | Read cards                                                              | Bot roster                     |
| `Sync`                                                            | DSH                           | One long stream per device, numbered, resuming where it broke off       | Everywhere                     |
| `ListRooms`, `GetRoom`, `ListRoomTimeline`                        | rooms                         | Room lists, timeline pages                                              | Conversation, Space            |
| `CreateSpace`, `UpdateSpace`, `AddMember`, `RemoveMember`         | rooms                         | Create a space, change its lead, add and remove members, attach folders | Space                          |
| `ListDeliverables`, `GetDeliverable`, `OpenFile`, `RenderPreview` | deliverables                  | The deliverables tab, versions, downloads, Office previews              | Deliverables                   |
| `ListMemory`, `EditMemory`, `DeleteMemory`                        | memory                        | View, edit and delete the three memories                                | Settings                       |
| `ListSchedules`, `CreateSchedule`, `UpdateSchedule`               | schedules                     | Schedules                                                               | Tasks (Scheduled)              |
| `DraftBot`, `SaveBot`, `ArchiveBot`                               | roster                        | The SuperAgent drafts a new Bot; the form only edits                    | Bot roster                     |
| `RegisterPush`, `GetServerInfo`                                   | system                        | Push tokens, server status and version                                  | Settings                       |

## Events

Each device opens one `Sync` stream when it connects. Every frame is either an A2A `StreamResponse` (a task, a message,
a status update or an artifact update) or a DSH change (a room, memory, a schedule, server status). Each frame has a
rising sequence number; the device remembers the last one and resumes from it on reconnect. When it has been away too
long, it reads everything once and then follows the stream.

## Decisions

- When the SuperAgent or a lead Bot raises one, its task enters `INPUT_REQUIRED` (answer or approve) or
  `AUTH_REQUIRED` (sign in or authorise); the question is in the status `message`, and its structured part is a
  `Decision`.
- Answering is a message to that task; the task returns to `WORKING`. When the task ends, the decision is withdrawn.
- Needs you on the tasks page is `ListTasks` filtered by these two states; notifications fire on them too.

## Deliverables

- Every task output is an `Artifact`. When the SuperAgent or a lead Bot hands one to you with upstream `present`, the
  plugin copies it as a version and adds the `Deliverable` extension; it then appears in the deliverables tab.
- File contents are never in messages: a `Part`'s `url` is a `dsh-file:` address, which the device fetches in chunks
  with `OpenFile` over link.
- Previews: Office files through `RenderPreview`, pages in the app's sandboxed window, images directly, anything else
  downloads.

## Extensions

`TaskDetails` is in `protocol/proto/dsh.proto`. A first draft of the other key extension messages:

```proto
syntax = "proto3";
package xshell.dsh.v1;
import "a2a.proto"; // lf.a2a.v1

// Who is speaking: Message.metadata["dsh.participant"]
message Participant {
  enum Kind { KIND_UNSPECIFIED = 0; KIND_HUMAN = 1; KIND_SUPERAGENT = 2; KIND_BOT = 3; }
  Kind kind = 1;
  string bot_id = 2;        // when kind is BOT
  string display_name = 3;
}

// A room: id is A2A's context_id
message Room {
  enum Kind { KIND_UNSPECIFIED = 0; KIND_CONVERSATION = 1; KIND_SPACE = 2; }
  enum ReportLevel { REPORT_LEVEL_UNSPECIFIED = 0; REPORT_LEVEL_ALL = 1; REPORT_LEVEL_RESULTS = 2; REPORT_LEVEL_DECISIONS = 3; }
  string id = 1;
  Kind kind = 2;
  string title = 3;
  string card = 4;          // the A2A tenant: superagent or space/<id>
  string lead_bot_id = 5;
  repeated string member_bot_ids = 6;
  ReportLevel report_level = 7;
  repeated string folders = 8; // the first is the main folder
}

// A deliverable: Artifact.metadata["dsh.deliverable"]
message Deliverable {
  enum Preview { PREVIEW_UNSPECIFIED = 0; PREVIEW_OFFICE = 1; PREVIEW_WEB = 2; PREVIEW_IMAGE = 3; PREVIEW_DOWNLOAD = 4; }
  string room_id = 1;
  string task_id = 2;
  int32 version = 3;
  Participant delivered_by = 4;
  google.protobuf.Timestamp delivered_at = 5;
  Preview preview = 6;
}

// A decision: data in the task status message
message Decision {
  enum Kind { KIND_UNSPECIFIED = 0; KIND_QUESTION = 1; KIND_APPROVAL = 2; KIND_SIGN_IN = 3; }
  Kind kind = 1;
  string prompt = 2;
  repeated string options = 3;
  repeated string deliverable_ids = 4;
}

// One frame of the Sync stream
message SyncFrame {
  int64 seq = 1;
  oneof payload {
    lf.a2a.v1.StreamResponse a2a = 2;
    RoomChanged room = 3;
    MemoryChanged memory = 4;
    ScheduleChanged schedule = 5;
    ServerStatus server = 6;
  }
}
```

Extension URIs live under `https://dsh.xshell.app/ext/`, such as `rooms/v1` and `deliverables/v1`; a card lists the
ones it supports in `capabilities.extensions`.

## Who implements it

Decided (2026-12-22): upstream verification showed our plugin can serve methods directly.

- **The plugin implements most of the protocol**: rooms, tasks, deliverables, memory, schedules and the roster, as the
  plugin's Remote methods.
- **The server stays thin**: signs in to dsh, carries calls and the event stream onto link, resumes `Sync`, sends files
  in chunks, sends notifications. It runs no agents and stores no business data.

## Versions and errors

- On connecting, a device and the server exchange versions: the DSH protocol (`v1`) and A2A (`1.0`). An app older than
  the server is read-only and asks for an update.
- Errors keep A2A's names (`TaskNotCancelableError`, `UnsupportedOperationError`); DSH's own are prefixed `dsh`, such
  as the server unable to reach dsh, or the wrong plugin version.

## Open questions

1. **Who numbers `Sync`**: proposed, the plugin, stored in dsh, so a server restart keeps every device's place.
2. **Opening A2A to outside agents**: the card's `supported_interfaces` and authentication, to be designed with link.
3. **Progress summaries**: how members' split of the work becomes a task's progress, decided after watching real runs.
