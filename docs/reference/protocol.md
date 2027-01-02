# DSH protocol

`v1`, on the data model of A2A v1.0. With it an app reads what there is, follows what changes, speaks in a space,
answers what waits for the person, talks to whoever does a task, stops one, sees what a lead did, opens what was handed to them, makes spaces, gives them MCP servers and skills, looks after what agents remember, and sets up what spaces do at set times; what is still to come is in [design/protocol.md](../design/protocol.md). Our plugin implements it inside dsh, and the host passes it on
to paired devices over link.

## Usage

For whatever shows a person their spaces, what is said and the tasks in them, what waits for their decision and what was
handed to them, and lets them speak there, decide and open it: the app, and the host on its behalf. The messages are described in `protocol/proto/`, `dsh.proto` beside A2A's own
`a2a.proto`; the package `@appxshell/dsh-protocol` and the crate `dsh-protocol` have the types generated from them. On
the wire they are proto JSON.

Search terms: A2A, new space, rename, archive, members, folders, MCP, tools, skills, space settings, secrets, API keys, memory, remember, forget, notes, schedules, recurring, reminder, every day, pause, chat, send a message, history, typing, streaming, tasks, needs you, approvals, approve, refuse, questions, answer, stop a task, cancel, talk to a Bot, handoffs, activity log, history of steps, files, download, preview, versions, live updates, subscribe, events.

## When not to use

| Need                                            | Use instead                                                                                                                  |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Open any other file on the host's computer      | Nothing: only what was handed over can be opened, on purpose                                                                 |
| Say something with a file, or to a member       | dsh's own web interface for a file; a member is spoken to by its lead only                                                   |
| Show how an answer came about                   | Nothing: reasoning, and what comes out of a tool, stay out, on purpose. [Which steps](#what-a-lead-did) a lead took is there |
| Follow what the members of a space do in detail | Nothing: the protocol tells what is handed to them and what comes back, on purpose                                           |
| Change who does a task, or what it is           | Say it to the lead of its space with `SendMessage`                                                                           |

## API

### Methods

| Name                | Takes                      | Gives                              | Description                                                                                                                                                                                                                                                                 |
| ------------------- | -------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ListSpaces`        | `ListSpacesRequest`        | `ListSpacesResponse`               | Every space: the default one, then the others, the newest first                                                                                                                                                                                                             |
| `CreateSpace`       | `CreateSpaceRequest`       | `Space`                            | [Makes a space](#making-a-space) for a matter, and has its lead start on it                                                                                                                                                                                                 |
| `UpdateSpace`       | `UpdateSpaceRequest`       | `Space`                            | [Changes](#changing-a-space) its `title` or its `folders`, puts it away or takes it out again                                                                                                                                                                               |
| `AddMember`         | `AddMemberRequest`         | `Space`                            | Puts a Bot into a space                                                                                                                                                                                                                                                     |
| `RemoveMember`      | `RemoveMemberRequest`      | `Space`                            | Takes a Bot out of it, and stops what it is at there                                                                                                                                                                                                                        |
| `ListTasks`         | A2A's `ListTasksRequest`   | A2A's `ListTasksResponse`          | Tasks, the last changed first. `contextId`, `status` and `statusTimestampAfter` narrow them; pages hold 50 unless `pageSize` says otherwise, 100 at most. Artifacts only with `includeArtifacts`                                                                            |
| `ListSpaceTimeline` | `ListSpaceTimelineRequest` | `ListSpaceTimelineResponse`        | What was said in a space, in the order it was said, messages from and to other spaces, [tasks and handoffs](#tasks-and-handoffs-on-the-timeline) included: the latest page, or with `pageToken` the one before. Pages hold 50 unless `pageSize` says otherwise, 100 at most |
| `ListSpaceActivity` | `ListSpaceActivityRequest` | `ListSpaceActivityResponse`        | [What the lead of a space did](#what-a-lead-did), step by step, and what the person allowed it or refused, the latest first; pages as above                                                                                                                                 |
| `SendMessage`       | A2A's `SendMessageRequest` | A2A's `SendMessageResponse`, empty | Says something to the lead of the space `contextId`, for the person, whose answer comes with `Sync`. With a `taskId`, [answers](#answering-a-decision) what that task waits for, or [speaks to whoever does it](#speaking-to-whoever-does-a-task)                           |
| `GetTask`           | A2A's `GetTaskRequest`     | A2A's `Task`                       | One task, with its artifacts and its [story](#what-a-task-is)                                                                                                                                                                                                               |
| `CancelTask`        | A2A's `CancelTaskRequest`  | A2A's `Task`                       | [Stops a task](#stopping-a-task), and gives it as it is then                                                                                                                                                                                                                |
| `ListDeliverables`  | `ListDeliverablesRequest`  | `ListDeliverablesResponse`         | The latest version of each deliverable, the last handed over first; `spaceId` keeps one space's. Earlier versions are among the artifacts of the tasks they came from                                                                                                       |
| `OpenFile`          | `OpenFileRequest`          | `OpenFileResponse`                 | The [file of a deliverable](#opening-a-deliverable) from `offset` on, 1 MiB at most, and the `size` of the whole                                                                                                                                                            |
| `RenderPreview`     | `RenderPreviewRequest`     | `RenderPreviewResponse`            | One page of a document or sheet as a PNG, from 1, and how many there are                                                                                                                                                                                                    |
| `GetSpaceContents`  | `GetSpaceContentsRequest`  | `SpaceContents`                    | The MCP servers and skills [of a space](#what-is-in-a-space)                                                                                                                                                                                                                |
| `AddMcpServer`      | `AddMcpServerRequest`      | `SpaceContents`                    | Adds an MCP server, by a program or an address, once it has answered                                                                                                                                                                                                        |
| `RemoveMcpServer`   | `RemoveMcpServerRequest`   | `SpaceContents`                    | Takes it away, with its secrets                                                                                                                                                                                                                                             |
| `SaveSkill`         | `SaveSkillRequest`         | `SpaceContents`                    | Adds a skill, or changes the one with its `id`                                                                                                                                                                                                                              |
| `RemoveSkill`       | `RemoveSkillRequest`       | `SpaceContents`                    | Takes it away                                                                                                                                                                                                                                                               |
| `ListMemory`        | `ListMemoryRequest`        | `ListMemoryResponse`               | [What agents remember](#what-agents-remember): every memory that has something in it, or the one of `card`                                                                                                                                                                  |
| `EditMemory`        | `EditMemoryRequest`        | `Memory`                           | Puts a text in the place of an entry, or adds it                                                                                                                                                                                                                            |
| `DeleteMemory`      | `DeleteMemoryRequest`      | `Memory`                           | Takes entries away                                                                                                                                                                                                                                                          |
| `ListSchedules`     | `ListSchedulesRequest`     | `Schedules`                        | Every [schedule](#what-a-space-does-at-set-times) of every space, those that go on first, by when                                                                                                                                                                           |
| `CreateSchedule`    | `CreateScheduleRequest`    | `Schedule`                         | Has a space do something at set times from now on                                                                                                                                                                                                                           |
| `UpdateSchedule`    | `UpdateScheduleRequest`    | `Schedule`                         | Changes one, pauses it, or lets it go on. What the request leaves out stays                                                                                                                                                                                                 |
| `RunSchedule`       | `RunScheduleRequest`       | `Schedule`                         | Has the space do it now too                                                                                                                                                                                                                                                 |
| `DeleteSchedule`    | `DeleteScheduleRequest`    | Nothing                            | Deletes one. That it is gone already is fine                                                                                                                                                                                                                                |
| `Sync`              | Nothing                    | A stream of `SyncFrame`            | Every change from now on. The first frame has the plugin's versions                                                                                                                                                                                                         |

A2A's `tenant` is ignored: tasks are narrowed by `contextId`. Fields that a side doesn't know are ignored too.

### Messages

| Name            | Where                                                                                                                               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Space`         | `ListSpaces`, `Sync`                                                                                                                | `id` is A2A's `contextId`, always `default` for the default Space. `title` is empty there and in a space that has none yet. `leadBotId` is empty when the SuperAgent leads. `memberBotIds` are the Bots that the person put there or the lead brought in, and `folders`, each a `Folder` with `id` and `title`, those of the person's that they work in, the main one first. `archived` when the person has [put it away](#changing-a-space) |
| `TaskDetails`   | `Task.metadata["dsh.task"]`                                                                                                         | `title`, in words the person understands; `botId`, empty when the SuperAgent does it itself; `messageId`, the message that stands for it on its space's timeline; and `startedAt`. The last two are missing from tasks of an older plugin                                                                                                                                                                                                    |
| `Handoff`       | `Message.metadata["dsh.handoff"]`                                                                                                   | On a message with which work goes to a Bot or comes back: `to`, a `Participant`; `title`, what the work is; and `outcome`, a task state, when it comes back                                                                                                                                                                                                                                                                                  |
| `Step`          | `ListSpaceActivity`, `Activity`                                                                                                     | Something that a lead did: `id`, `at`, `kind`, what it was `about`, `whom` it was with, `failed` when it came to nothing, and `verdict` when it isn't the step itself but the person's word on it                                                                                                                                                                                                                                            |
| `Decision`      | `Part.metadata["dsh.decision"]`, on the parts of `Task.status.message` of a task that waits, and of the timeline once it is settled | `id` is what an answer names it by, and `requestId` the same for all that were asked at once. `kind` is a question or an approval; the part's `text` is the question, or why the action is needed, or for a tool of an MCP server the server's `title`. `options` and `multiple` belong to a question, `tool` and `toolInput`, what the tool would be run with as JSON, to an approval                                                       |
| `Answer`        | `Part.metadata["dsh.answer"]`, on the parts of a message to a task that waits, and of the timeline once it is settled               | `decisionId`, and for a question `selected`, the labels picked, with the part's `text` for the person's own words; for an approval `verdict`, `VERDICT_ALLOWED` or `VERDICT_REFUSED`                                                                                                                                                                                                                                                         |
| `Deliverable`   | `Artifact.metadata["dsh.deliverable"]`                                                                                              | `spaceId`, `taskId`, `version` from 1, `deliveredAt`, and `messageId`, the message of its space's timeline that it came with. Every version has the same `artifactId`                                                                                                                                                                                                                                                                        |
| `SpaceContents` | The methods for what is in a space, `Sync`                                                                                          | `spaceId`, `mcpServers` and `skills`, in the order they were added                                                                                                                                                                                                                                                                                                                                                                           |
| `McpServer`     | `SpaceContents`                                                                                                                     | `id`, `title`, `commandLine` or `url`, `secretNames`, `tools` by the server's names for them, and `onlyReads`                                                                                                                                                                                                                                                                                                                                |
| `Skill`         | `SpaceContents`                                                                                                                     | `id`, `title`, `description` and `instructions`                                                                                                                                                                                                                                                                                                                                                                                              |
| `Memory`        | The methods for memory, `Sync`                                                                                                      | `card`, which says whose it is, and `entries` in the order they came, each with an `id` and a line of `text`                                                                                                                                                                                                                                                                                                                                 |
| `Schedule`      | The methods for schedules, `Sync`                                                                                                   | `title`, the `instruction` that the lead is told, its `timing`, its `state` (active, paused or ended), when it is due next (`next_at`) and when it last was (`last_at`)                                                                                                                                                                                                                                                                      |
| `Timing`        | In a `Schedule`                                                                                                                     | `repeat`: once on a `date`, daily, weekly on `weekdays` (1 is Monday) or monthly on `day_of_month`, at a `time` in a `time_zone`. `REPEAT_UNSPECIFIED` is a rule of an agent's that the others have no room for                                                                                                                                                                                                                              |
| `Scheduled`     | `Message.metadata["dsh.scheduled"]`                                                                                                 | The `schedule_ids` that made the lead begin. The message has their instructions as its text, and the person as its participant                                                                                                                                                                                                                                                                                                               |
| `Participant`   | `Message.metadata["dsh.participant"]`                                                                                               | Who says it: `kind` is the person, the SuperAgent or a Bot, and a Bot has `botId` and `displayName`                                                                                                                                                                                                                                                                                                                                          |
| `BetweenSpaces` | `Message.metadata["dsh.between"]`                                                                                                   | On [what the lead of one space wrote to another](#messages-between-spaces): `fromSpaceId` and `toSpaceId`, and `personsWords`, what the person said, when their SuperAgent passes it on                                                                                                                                                                                                                                                      |
| `Activity`      | `Sync`                                                                                                                              | What the lead of a space does now: `working`, with the `step` that it has just begun, `saying` with the next piece of its message, or `idle`, with a `failure` when it broke off. With a `taskId` it is what the Bot does that the task was handed to, of which only `working` is told                                                                                                                                                       |
| `SyncFrame`     | `Sync`                                                                                                                              | One of `versions`, `a2a` (a `StreamResponse` with a whole `Task` or a `Message`), `space` (a whole `Space`), `contents` (a whole `SpaceContents`), `memory` (a whole `Memory`), `schedules` (all `Schedules`, when one has changed) and `activity`                                                                                                                                                                                           |
| `Versions`      | `Sync`                                                                                                                              | The DSH protocol's, `v1`, and A2A's, `1.0`                                                                                                                                                                                                                                                                                                                                                                                                   |

Every message on a timeline and in a task has when it was said in `Message.metadata["dsh.time"]`, a timestamp in proto JSON.

A deliverable's file is a part with the `url` `dsh-file:<artifactId>/<version>` and a `filename`.

### Task states

| State                       | When                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `TASK_STATE_WORKING`        | From its start, and again once every decision is answered                                                                                  |
| `TASK_STATE_INPUT_REQUIRED` | While it waits for a decision, also when its lead goes on meanwhile. All that wait are in the status message, one part each                |
| `TASK_STATE_COMPLETED`      | The lead, or the Bot it was handed to, came to an end                                                                                      |
| `TASK_STATE_FAILED`         | It broke off, and the status message says why. A task under way when dsh stops ends like this, unless it waits for an answer to a question |
| `TASK_STATE_CANCELED`       | Someone stopped it                                                                                                                         |
| `TASK_STATE_REJECTED`       | The Bot it was handed to can't take it                                                                                                     |

### Errors

| Name                           | When                                                                                                                                                                                                                    | Over link |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `InvalidParamsError`           | The request isn't the message that the method takes, or names a space that isn't there                                                                                                                                  | 400       |
| `TaskNotFoundError`            | `GetTask`, `CancelTask` or `SendMessage` for a task that isn't there                                                                                                                                                    | 404       |
| `TaskNotCancelableError`       | `CancelTask` for a task that has ended                                                                                                                                                                                  | 409       |
| `ContentTypeNotSupportedError` | `SendMessage` with a part that is neither text nor an answer                                                                                                                                                            | 400       |
| `UnsupportedOperationError`    | `SendMessage` with words and the `taskId` of a task that has ended; any method that changes the default Space or what is in it; `SendMessage` to a space that is put away, and any change to it but taking it out again | 400       |
| `dshNotWaitingError`           | `SendMessage` with an answer to what doesn't wait for one any more: it was answered already, maybe elsewhere, or withdrawn                                                                                              | 409       |
| `dshNoFileError`               | `OpenFile` or `RenderPreview` with an address that nothing was handed over under, or whose copy is gone                                                                                                                 | 404       |
| `dshServerFailedError`         | `AddMcpServer` with a server that doesn't start, answer or list its tools. The message says why, for the person too                                                                                                     | 422       |
| `dshNoFolderError`             | `CreateSpace` or `UpdateSpace` with a folder that isn't there any more, isn't a folder, or isn't named from its root                                                                                                    | 422       |
| `dshFolderNotAllowedError`     | `CreateSpace` or `UpdateSpace` with a folder that [holds too much](#making-a-space)                                                                                                                                     | 422       |
| `dshNoPreviewError`            | `RenderPreview` of a file that has no such page, or that dsh can't draw                                                                                                                                                 | 422       |

Over link, the host adds its own:

| Name                   | When                                                                                                                                                                                 | Over link |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| `MethodNotFoundError`  | The host has nothing at that path, or takes another method there                                                                                                                     | 404       |
| `InternalError`        | dsh or the plugin failed at it                                                                                                                                                       | 500       |
| `dshOfflineError`      | The host is there, but dsh isn't                                                                                                                                                     | 503       |
| `dshNoPluginError`     | dsh runs without the DSH Shell plugin                                                                                                                                                | 503       |
| `dshOnlyHereError`     | `AddMcpServer` with a `commandLine`, or `CreateSpace` or `UpdateSpace` with the `path` of a folder, over link: programs to run and folders are named on the host's own computer only | 403       |
| `dshOtherVersionError` | The plugin speaks other versions of the protocol than the host                                                                                                                       | 503       |

### Over link

HTTP requests, which link carries to the host; the host opens no port for them. The paths are those that A2A gives
its own methods in `a2a.proto`, and ours follow them:

| Request                                     | Method              |
| ------------------------------------------- | ------------------- |
| `GET /spaces`                               | `ListSpaces`        |
| `POST /spaces`                              | `CreateSpace`       |
| `PATCH /spaces/{id}`                        | `UpdateSpace`       |
| `POST /spaces/{id}/members`                 | `AddMember`         |
| `DELETE /spaces/{id}/members/{botId}`       | `RemoveMember`      |
| `GET /spaces/{id}/timeline`                 | `ListSpaceTimeline` |
| `GET /spaces/{id}/activity`                 | `ListSpaceActivity` |
| `POST /message:send`                        | `SendMessage`       |
| `GET /spaces/{id}/contents`                 | `GetSpaceContents`  |
| `POST /spaces/{id}/mcpServers`              | `AddMcpServer`      |
| `DELETE /spaces/{id}/mcpServers/{serverId}` | `RemoveMcpServer`   |
| `POST /spaces/{id}/skills`                  | `SaveSkill`         |
| `DELETE /spaces/{id}/skills/{skillId}`      | `RemoveSkill`       |
| `GET /tasks`                                | `ListTasks`         |
| `GET /tasks/{id}`                           | `GetTask`           |
| `POST /tasks/{id}:cancel`                   | `CancelTask`        |
| `GET /deliverables?spaceId=…`               | `ListDeliverables`  |
| `GET /memory?card=…`                        | `ListMemory`        |
| `POST /memory`                              | `EditMemory`        |
| `POST /memory:delete`                       | `DeleteMemory`      |
| `GET /schedules`                            | `ListSchedules`     |
| `POST /schedules`                           | `CreateSchedule`    |
| `PATCH /schedules/{id}`                     | `UpdateSchedule`    |
| `POST /schedules/{id}/runs`                 | `RunSchedule`       |
| `DELETE /schedules/{id}`                    | `DeleteSchedule`    |
| `GET /files?url=…&offset=…`                 | `OpenFile`          |
| `GET /previews?url=…&page=…`                | `RenderPreview`     |
| `GET /sync`                                 | `Sync`              |

- **The request's other fields** are the query, by their names in proto JSON:
  `/tasks?status=TASK_STATE_INPUT_REQUIRED&pageSize=20`. Of a `POST` the whole request is the body, as JSON; the
  space in the path is the one that counts.
- **The answer** is the method's, as JSON, with status 200. An error has the status above and the body
  `{"error": {"name": …, "message": …}}`. Go by the name; the message is for a log, and
  only that of `dshServerFailedError` for the person.
- **`Sync`** answers with a line for each `SyncFrame` (`application/x-ndjson`), the first with the versions, for as long as
  the device reads. The answer ends when the host loses the plugin. The device then asks for `/sync` again, which says
  why while it can't be had, and reads the lists again.
- **Before the host is ready** link itself answers 503, without a body.
- In the app, `Connection` (`app/connection/`) does this, and `linked(host)` gives one for a joined host.

### In the host

| Name                                | Type                              | Description                                                                                                                                  |
| ----------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `Host::call(method, request)`       | `Result<Value, CallError>`        | One of the methods above but `Sync`, by name. Any other name is refused here and never reaches dsh                                           |
| `Host::sync()`                      | `Result<Subscription, CallError>` | Opens `Sync` and takes its first frame. `CallError::OtherVersion` when the plugin speaks other versions, `NoPlugin` when dsh runs without it |
| `Host::status()`, `Host::changes()` | `Status`, `Changes`               | What stands between the person and their work, and when that or the devices have changed                                                     |

## Examples

What waits for the person, in every space. The request over link:

```http
GET /tasks?status=TASK_STATE_INPUT_REQUIRED
```

A task among the answers:

```json
{
  "id": "task-1",
  "contextId": "space-1",
  "status": {
    "state": "TASK_STATE_INPUT_REQUIRED",
    "message": {
      "messageId": "message-2",
      "contextId": "space-1",
      "taskId": "task-1",
      "role": "ROLE_AGENT",
      "parts": [
        {
          "text": "Which of the two dates suits you?",
          "metadata": {
            "dsh.decision": {
              "id": "session-1/call-1/day",
              "requestId": "session-1/call-1",
              "kind": "KIND_QUESTION",
              "options": [{ "label": "Friday" }, { "label": "Saturday" }]
            }
          }
        }
      ]
    },
    "timestamp": "2026-12-23T02:28:21Z"
  },
  "metadata": { "dsh.task": { "title": "Trip to Kyoto", "botId": "researcher" } }
}
```

Answering it:

```http
POST /message:send

{
  "message": {
    "messageId": "5a0e6c0e-3c55-4c0b-8d5e-6a8f2b7c9d10",
    "taskId": "task-1",
    "role": "ROLE_USER",
    "parts": [
      {
        "text": "",
        "metadata": { "dsh.answer": { "decisionId": "session-1/call-1/day", "selected": ["Saturday"] } }
      }
    ]
  }
}
```

Showing everything and keeping it current, in the host. The stream is opened first, so nothing falls between the lists
and the first change:

```rust
use dsh_host::{Host, service::CallError};
use serde_json::json;

async fn follow(host: &Host) -> Result<(), CallError> {
    let mut changes = host.sync().await?;
    let spaces = host.call("ListSpaces", json!({})).await?;
    let tasks = host.call("ListTasks", json!({ "includeArtifacts": true })).await?;
    println!("{spaces}\n{tasks}");
    while let Some(change) = changes.next().await {
        println!("{}", change?);
    }
    Ok(())
}
```

Saying something in the default Space, over link:

```http
POST /message:send

{
  "message": {
    "messageId": "0b0c3a0e-7c0e-4f0b-9d3e-0a3f5b0f6c11",
    "contextId": "default",
    "role": "ROLE_USER",
    "parts": [{ "text": "Where could we go in May?" }]
  }
}
```

What `Sync` then tells, a line each:

```json
{"activity":{"spaceId":"default","working":{}}}
{"a2a":{"message":{"messageId":"0b0c3a0e-7c0e-4f0b-9d3e-0a3f5b0f6c11","contextId":"default","role":"ROLE_USER","parts":[{"text":"Where could we go in May?"}],"metadata":{"dsh.participant":{"kind":"KIND_HUMAN"}}}}}
{"activity":{"spaceId":"default","saying":"Kyoto is "}}
{"activity":{"spaceId":"default","saying":"lovely then."}}
{"a2a":{"message":{"messageId":"message-7","contextId":"default","role":"ROLE_AGENT","parts":[{"text":"Kyoto is lovely then."}],"metadata":{"dsh.participant":{"kind":"KIND_SUPERAGENT"}}}}}
{"activity":{"spaceId":"default","idle":{}}}
```

Giving a space tools at an address, over link:

```http
POST /spaces/space-1/mcpServers

{
  "title": "Maps",
  "url": "https://maps.example/mcp",
  "secrets": { "Authorization": "Bearer …" },
  "onlyReads": true
}
```

What everyone who follows then hears, the answer being the same without the frame around it:

```json
{
  "contents": {
    "spaceId": "space-1",
    "mcpServers": [
      {
        "id": "maps",
        "title": "Maps",
        "url": "https://maps.example/mcp",
        "secretNames": ["Authorization"],
        "tools": ["search", "route"],
        "onlyReads": true
      }
    ]
  }
}
```

More messages, which the tests of both languages read, are in `protocol/fixtures/`.

## Speaking in a space

- **The id is the sender's**: a new one for each message, and the same one to send it again when no answer came. The same
  id counts once, also after dsh has started again, so sending again is safe.
- **While the lead works, a message waits** until it is done, and comes in `Sync` when the lead takes it up. Messages are
  taken up in the order they were sent.
- **Every device hears the same**: the message itself, and the answer to it, whoever sent it and wherever, dsh's own
  interface included.
- **An answer grows and is then replaced**: show the pieces of `saying` one after the other, and the whole message in their
  place when it comes. `working` and `idle` void what has grown, since the model can break off and start over.
- **Whoever joins in the middle** gets, right after the versions, what each lead at work has said so far. A lead that isn't
  told of is idle.
- **What is said** is what the person and the lead say in words, and what the lead hands over: a message whose parts are the
  files, once their copies are kept. So is what the person [decided](#answering-a-decision), and so are [tasks and handoffs](#tasks-and-handoffs-on-the-timeline). What was handed over before the plugin did this is only among the deliverables. Left out are reasoning, tools, and what dsh and
  our plugin tell the lead.
- **The default Space** goes on in the latest of its sessions in dsh that isn't archived. Its timeline has what was said in
  that one; earlier ones are in dsh's own interface.

## Tasks and handoffs on the timeline

- **A task is a message without parts**: its `taskId` names the task, which has all there is to show, also as it changes.
  It comes after what was said before the task began.
- **A handoff is a message with a `Handoff`**: a lead gives a member work, or tells it more, or a member is done. Who hands
  on is the participant; the text is what they say with it, which is long and meant to be folded. In the default Space
  there are none, because what the SuperAgent hands to a Bot is a task.

## Speaking to whoever does a task

- **While it goes on**, a message with its `taskId` and text reaches the Bot that does it, or the lead when it is the
  lead's own, at their next step, without waiting for the end. The message and what they say to it are in the task's
  history and not on the space's timeline, unless it is the lead's own.
- **After a Bot has ended**, send the text with the space's `contextId`, the task among `referenceTaskIds`, and no
  `taskId`. The same Bot goes on from where it was, which is another task, as A2A has it. What a lead did itself is
  gone on with by speaking in its space.
- **It answers no decision.** A task that waits for one goes on waiting; words in the lead's own task still reach it.

## Stopping a task

- **Whoever works on it stops**: the Bot it was handed to, or the lead with all its members. A command that is running is
  ended, and a question or approval that waits is withdrawn.
- **The answer comes once it has ended**, as `TASK_STATE_CANCELED`, or after 10 seconds with the task as it is then. The end
  is told in `Sync` either way.
- **What was made stays**: files as they are, and everything handed over. Words that weren't finished are lost,
  and so is what the person said to the Bot and it hadn't heard yet.
- **What else the person said stays too.** A lead that was stopped takes up the messages that waited for it. The lead that
  handed a Bot the work hears that the person stopped it, so it doesn't start again by itself.

## What a lead did

- **A step** is a tool that the lead used, work it got back from a Bot, a turn that broke off or was stopped. `kind` says
  which; `about` is what it was about, in the agent's words or a file's name, 200 characters at most; the address of a page
  comes without what follows its path. Show them as text: nothing in them is to be run or opened.
- **The person's word on it** is a step of its own, with the `kind` and `about` of what was asked for and a `verdict`.
- **Left out** are what came out of a tool, looking at how its own work stands, and what members and Bots do by themselves.
- **What it is at now** is the `step` of its `Activity`, which has the same `id` as the step in the list.

## Making a space

- **A `title` and a `purpose` are enough.** The title has 80 characters at most. The purpose is the first thing the person says
  in the new space, so its lead starts on it at once; it is on the timeline like anything else they say. The answer comes
  when the lead has it, with the whole `Space`, which `Sync` tells everyone else of.
- **`leadBotId`** is the Bot that leads, the General Bot without one. **`memberBotIds`** are there from the start; who leads
  is left out. Any space's lead brings in others when the work needs them, and they are its members from then on.
- **`folders`** are the person's own that the space works in, 20 at most, the main one first. Without any, it has an empty
  one of its own in dsh's folder, which `Space` doesn't show. Each is a `path`, from the root of the host's computer, or the
  `id` of one that another space works in already.
- **A path is taken on the host's own computer only**, and never given out: a device gets a folder's name and an `id`. Over
  link, a request with a `path` is refused by the host, whichever folder it is. A device can still make a space in a folder
  that another space has, as it can already speak to the Bots that work there.
- **A folder that holds too much is refused** everywhere: the person's whole home folder, or one that it is in; a hidden folder
  in it, where programs keep settings and keys; a whole disk; and dsh's own folder, or one that it is in. Links are followed
  first.
- **In their folders, agents read and write as they need to.** Before one looks at anything else on the computer, its lead has to
  ask the person, as an approval with the `tool` `read`, `glob` or `grep`; a member can't ask, and is refused. Folders for
  temporary files are open to all, as dsh has it.
- Two spaces can have the same title, and work in the same folder. What is asked twice is made twice.

## Changing a space

- **What `UpdateSpace` leaves out stays as it is.** `folders` is a whole new list, as for making a space; an empty one leaves
  the space none. Folders that it has already stay by their `id`, also when they have gone from the computer meanwhile. What
  the agents have made in the space's own empty folder stays in their reach. An agent at work goes on where it is, and
  starts in the new main folder with its next turn.
- **A Bot that is taken out** stops what it is at, is gone from `memberBotIds`, and gets no more work from the lead, which is told
  why. Put in again, it takes up what it knows of the space. The lead can't be taken out, and who leads stays.
- **`archived`** puts a space away once its matter is over, and takes it out again. All work in it stops: its tasks end as
  canceled, and with them what they waited for, and its schedules are paused, also after it is out again. Nobody can say anything in it, other spaces don't know of it, and nothing in
  it can be changed until it is out again. What was said and handed over can still be read and opened. It is dsh's own
  archive, so doing it in dsh's interface is the same, but for the schedules that go on, which dsh deletes then.

## Messages between spaces

- **The lead of a space writes to another's** with a tool that the agents have; no method does it. The message is on both
  timelines, with the same `messageId` and `BetweenSpaces` on it. Its `Participant` is the lead who wrote it, and its role is
  `ROLE_AGENT`: it is never the person's.
- **The SuperAgent passes on what the person said** to it, as `personsWords` beside its own message. The plugin lets through only
  what stands word for word in one of the last ten things that they said in the default Space. The other lead takes it up as
  if they had said it there.
- **The default Space shows what the SuperAgent wrote** to another, and not what came back: the SuperAgent tells that in its
  own words. No other space can write there, but for one answer to each message of the SuperAgent's.
- **It answers nothing for the person**: a decision goes on waiting, whatever another space writes, `personsWords` or not.

## Answering a decision

- **Asked at once, answered at once**: one message answers all decisions with the same `requestId`, a part each. A question
  that it leaves out, or answers with nothing, is skipped: the lead is told to go on without it and not to ask again.
- **A question** takes any of its `options` when it is `multiple`, with the person's own words beside them or not.
  Otherwise it takes one option or their own words.
- **An approval** allows its action this once, or refuses it. It takes no words.
- **The first answer counts**, from any device or from dsh's own interface, and the task changes for everyone. Whoever
  comes second gets `dshNotWaitingError`, and so does whoever sends an answer again because nothing came back: either way
  there is nothing left to do.
- **It stays on the timeline**, whoever answered and wherever: a message of the person's in which each part that was asked,
  with its `Decision`, is followed by its answer, with its `Answer`. One with nothing picked and nothing said was skipped.
- **A question outlives its wait**: its lead goes on after two minutes, the task stays `TASK_STATE_INPUT_REQUIRED`, and
  the answer still reaches the lead, also after dsh has started again. When dsh stopped before the lead went on, the
  questions with their answers reach it as a message of the person's, in the space's timeline like any other. An
  approval holds its action for as long as it takes, and is withdrawn when dsh stops.

## What is in a space

- **The person puts it there, for the agents that work in this space**: its lead and its members, and nobody in another. The
  default Space has none, and refuses.
- **It reaches agents at work too.** A change is answered once those that are open have it, or after 10 seconds. What is
  removed is gone from them as well.
- **An MCP server is tried before it is kept.** `AddMcpServer` starts the program, or asks at the address, for 90 seconds at
  most, since the first start often downloads it. One that fails leaves nothing behind. `tools` are those that it had then.
- **Its secrets go in and never come out.** `secrets` are variables for a program and headers for an address. They are kept in
  dsh's own store of credentials and deleted with the server or the space. Answers have their names alone. So it is with an argument
  that looks like a secret, shown as `•••`, and with what follows the path of an address, which isn't shown.
- **A program is named on the host's own computer only**, since it can do whatever the person can. Over link, a request with a
  `commandLine` is refused by the host. `commandLine` is split at its spaces, quotation marks aside; no shell reads it, so
  variables and `|` mean nothing. An address has to be `https`, or on the host's own computer.
- **The person is asked before each use** of its tools, as an approval of the lead's. A member can't ask, so it leaves that
  use to its lead. With `onlyReads`, which the person says of the server, nobody is asked.
- **A skill** has a `title`, a `description` that agents go by to take it up, and `instructions`, which they read then.
  `SaveSkill` without an `id` adds one, and with an `id` replaces that one.
- A space has 20 of each at most.

## What agents remember

- **Three kinds, each with a `card`**: `superagent` has what the SuperAgent knows about the person, `bot/<id>` what a Bot has
  learned in its role, which it has with it in every space, and `space/<id>` the notes of a space, which its lead keeps. The
  default Space has no notes.
- **The agents write it themselves**, with tools of their own, and have it before them in every conversation. What changes
  counts from the next thing that is said there.
- **The person has the last word**: whatever an agent has noted can be corrected or deleted, and what the person adds is as good
  as what the agent does. An `entryId` or one of the `entryIds` that is gone by now doesn't matter: the text is then added.
- **An entry is a line** of 500 characters at most, and its `id` is another one once its text is. The same text twice is one
  entry. A memory has 10,000 characters at most.
- **Private matters** of the person's or of others, such as health and money, stay out of the SuperAgent's, unless the person
  has asked it to remember them.
- **The notes go with their space**, when it is deleted in dsh.

## What a space does at set times

A `Schedule` tells the lead of its space an instruction at set times, as if the person had said it then. What comes of it is
a message in that space, like any answer, and a task when it takes work.

```json
{
  "spaceId": "default",
  "title": "Morning news",
  "instruction": "Tell me what is new in my field, in five lines",
  "timing": { "repeat": "REPEAT_WEEKLY", "time": "08:00", "weekdays": [1, 2, 3, 4, 5], "timeZone": "Europe/Vienna" }
}
```

- `CreateSchedule` refuses with `InvalidParamsError` what never comes: a date that has passed, no weekday, a day that no month
  has. So does `UpdateSchedule`.
- Without a `timeZone` the host's counts. A time that a clock skips in spring is left out that day.
- On day 29, 30 or 31, a shorter month has its last day instead.
- When several are due at once in one space, its lead gets them as one message. After the host was off, each is told once, however
  often it was due.
- A paused one goes on at its next time once `paused` is `false`. One that has ended goes on when it gets a new `timing`.
- `RunSchedule` refuses with `UnsupportedOperationError` while the space is at the same one.

## Opening a deliverable

- **The address** is the `url` of its part, `dsh-file:<artifactId>/<version>`, for any version. It is looked up among what was
  handed over and is never taken for a path, so it leads to nothing else on the host's computer.
- **A file comes in pieces**: ask from `offset` 0, add up the `data`, and ask again from where it ends until that is the `size`.
  A version never changes, so a device can go on later, or after link was lost. The bytes are base64 in the JSON.
- **A preview** is for what a device can't show itself: Word, PowerPoint, Excel, OpenDocument and PDF, drawn by dsh. A document has its
  pages; a sheet has a picture for each piece of it, 50 at most. Whatever else a file is, its name says so.
- **It is made by an agent**, who may have read anything: show a page of the web shut in, without the network, the app's data or other
  windows ([how the app does it](../design/protocol.md#deliverables)).

## What a task is

- **Handed to a Bot**: what the SuperAgent gives to a Bot, from the moment it does until the Bot stops. Its title is the
  one the SuperAgent gave it. When the same Bot is told more after it has stopped,
  that is another task with the same title, whose messages have the earlier one in `referenceTaskIds`.
- **The lead's own**: what you asked for, once it takes more than an answer. It opens when the lead of a space puts a
  member to work, and when any lead, the SuperAgent included, raises a decision or hands something over. It ends when the
  lead has nothing more to do, no member works and nothing waits for you. Its title is the first line of what you said
  last, at most 80 characters. An answer in words alone opens no task.
- What the members of a space split among themselves stays inside the lead's task.
- **Its history is its story**: what was asked or handed out, handoffs, decisions once they are settled, what was handed
  over, and what the person said about it, with the answers. Its result is an artifact with the last words of whoever did
  it. `ListTasks` leaves histories out with a `historyLength` of 0; `Sync` has whole tasks, so there is no `SubscribeToTask`.

## How it is built

- The methods are Remote methods of the plugin (`plugin/src/protocol/`), at `/api/dshShell/<method>` in dsh's web API,
  with the request as the argument `request`. `Sync` is a stream of the same service.
- What they answer from is in `plugin/src/records/`: spaces and tasks as proto JSON in dsh's storage. A change is told
  after it is written, so nobody hears of something that the next start of dsh won't know.
- What the person decides goes through `plugin/src/decisions/`. While dsh waits, it is our answer to dsh's own request, which
  dsh's interface can answer too; a question that isn't waited for any more is answered with upstream's `userQuestions`.
- What is said is in `plugin/src/timeline/`, which reads dsh's session logs and keeps nothing itself. A page's token is a place
  in the log.
- What a lead did is read from the same logs by `plugin/src/activity/`, in which `steps.ts` says what each tool comes to. Tasks are
  stopped and spoken to in `plugin/src/tasks/control.ts`, with upstream's `cancel` and `subagents.prompt`.
- A space is made in `plugin/src/spaces/create.ts`, its folders are in `folders.ts` beside it, and what agents are told of the
  place they work in, and may look at, in `place.ts`.
- What is in a space is in `plugin/src/contents/`: kept in dsh's storage, by upstream's configuration for its MCP client, and
  given to each agent as upstream's own plugins for MCP servers and skills.
- What agents remember is in `plugin/src/memory/`: Markdown files in dsh's folder, `dsh-shell/memory/<card>.md`, an entry on each
  line. They are read anew each time, so the person can change them by hand as well.
- Schedules are upstream's (`dsh-schedule`), and `plugin/src/schedules/` puts them in these words and keeps each lead to those of
  its own space. A schedule of dsh's that is for none of our spaces isn't listed.
- `Sync` has no numbers yet: whoever loses it opens it again and reads the lists again, and the timelines it shows.
- `OpenFile` and `RenderPreview` are in `plugin/src/deliverables/files.ts`. Previews come from upstream's `officeKit`; where
  dsh runs without it, there are none.
- A deliverable's versions are copies in dsh's folder, `dsh-shell/deliverables/<artifactId>/<version>/`. The same path
  handed over again in the same space is the next version.
