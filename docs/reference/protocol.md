# DSH protocol

`v1`, on the data model of A2A v1.0. It can only be read from so far; what is still to come is in
[design/protocol.md](../design/protocol.md). Our plugin implements it inside dsh, and the host passes it on
to paired devices over link.

## Usage

For whatever shows a person their spaces, the tasks in them, what waits for their decision and what was handed to them:
the app, and the host on its behalf. The messages are described in `protocol/proto/`, `dsh.proto` beside A2A's own
`a2a.proto`; the package `@appxshell/dsh-protocol` and the crate `dsh-protocol` have the types generated from them. On
the wire they are proto JSON.

Search terms: A2A, tasks, needs you, approvals, questions, files, versions, live updates, subscribe, events.

## When not to use

| Need                                            | Use instead                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Speak in a space, or answer a decision          | dsh's own web interface, until `SendMessage` [is there](../design/protocol.md#methods-still-to-come) |
| Open a deliverable's file                       | The file itself, on the host's machine, until `OpenFile` is there                                    |
| Read what was said in a space                   | dsh's own web interface, until `ListSpaceTimeline` is there                                          |
| Follow what the members of a space do in detail | Nothing: the protocol tells only of the lead's task, on purpose                                      |

## API

### Methods

| Name               | Takes                     | Gives                      | Description                                                                                                                                                                                      |
| ------------------ | ------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ListSpaces`       | `ListSpacesRequest`       | `ListSpacesResponse`       | Every space: the default one, then the others, the newest first                                                                                                                                  |
| `ListTasks`        | A2A's `ListTasksRequest`  | A2A's `ListTasksResponse`  | Tasks, the last changed first. `contextId`, `status` and `statusTimestampAfter` narrow them; pages hold 50 unless `pageSize` says otherwise, 100 at most. Artifacts only with `includeArtifacts` |
| `GetTask`          | A2A's `GetTaskRequest`    | A2A's `Task`               | One task, with its artifacts                                                                                                                                                                     |
| `ListDeliverables` | `ListDeliverablesRequest` | `ListDeliverablesResponse` | The latest version of each deliverable, the last handed over first; `spaceId` keeps one space's. Earlier versions are among the artifacts of the tasks they came from                            |
| `Sync`             | Nothing                   | A stream of `SyncFrame`    | Every change from now on. The first frame has the plugin's versions                                                                                                                              |

A2A's `tenant` is ignored: tasks are narrowed by `contextId`. Fields that a side doesn't know are ignored too.

### Messages

| Name          | Where                                                                                       | Description                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Space`       | `ListSpaces`, `Sync`                                                                        | `id` is A2A's `contextId`, always `default` for the default Space. `title` is empty there and in a space that has none yet. `leadBotId` is empty when the SuperAgent leads |
| `TaskDetails` | `Task.metadata["dsh.task"]`                                                                 | `title`, in words the person understands, and `botId`, empty when the SuperAgent does it itself                                                                            |
| `Decision`    | `Part.metadata["dsh.decision"]`, on the parts of `Task.status.message` of a task that waits | `kind` is a question or an approval; the part's `text` is the question, or why the action is needed. `options` and `multiple` belong to a question, `tool` to an approval  |
| `Deliverable` | `Artifact.metadata["dsh.deliverable"]`                                                      | `spaceId`, `taskId`, `version` from 1, `deliveredAt`. Every version has the same `artifactId`                                                                              |
| `SyncFrame`   | `Sync`                                                                                      | One of `versions`, `a2a` (a `StreamResponse` with a whole `Task`) and `space` (a whole `Space`)                                                                            |
| `Versions`    | `Sync`                                                                                      | The DSH protocol's, `v1`, and A2A's, `1.0`                                                                                                                                 |

A deliverable's file is a part with the `url` `dsh-file:<artifactId>/<version>` and a `filename`.

### Task states

| State                       | When                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `TASK_STATE_WORKING`        | From its start, and again once every decision is answered                                     |
| `TASK_STATE_INPUT_REQUIRED` | While it waits for a decision. All that wait are in the status message, one part each         |
| `TASK_STATE_COMPLETED`      | The lead, or the Bot it was handed to, came to an end                                         |
| `TASK_STATE_FAILED`         | It broke off, and the status message says why. A task under way when dsh stops ends like this |
| `TASK_STATE_CANCELED`       | Someone stopped it                                                                            |
| `TASK_STATE_REJECTED`       | The Bot it was handed to can't take it                                                        |

### Errors

| Name                 | When                                                | Over link |
| -------------------- | --------------------------------------------------- | --------- |
| `InvalidParamsError` | The request isn't the message that the method takes | 400       |
| `TaskNotFoundError`  | `GetTask` for a task that isn't there               | 404       |

Over link, the host adds its own:

| Name                   | When                                                           | Over link |
| ---------------------- | -------------------------------------------------------------- | --------- |
| `MethodNotFoundError`  | The host has nothing at that path, or only takes a `GET` there | 404       |
| `InternalError`        | dsh or the plugin failed at it                                 | 500       |
| `dshOfflineError`      | The host is there, but dsh isn't                               | 503       |
| `dshNoPluginError`     | dsh runs without the DSH Shell plugin                          | 503       |
| `dshOtherVersionError` | The plugin speaks other versions of the protocol than the host | 503       |

### Over link

HTTP requests, which link carries to the host; the host opens no port for them. The paths are those that A2A gives
its own methods in `a2a.proto`, and ours follow them:

| Request                       | Method             |
| ----------------------------- | ------------------ |
| `GET /spaces`                 | `ListSpaces`       |
| `GET /tasks`                  | `ListTasks`        |
| `GET /tasks/{id}`             | `GetTask`          |
| `GET /deliverables?spaceId=…` | `ListDeliverables` |
| `GET /sync`                   | `Sync`             |

- **The request's other fields** are the query, by their names in proto JSON:
  `/tasks?status=TASK_STATE_INPUT_REQUIRED&pageSize=20`.
- **The answer** is the method's, as JSON, with status 200. An error has the status above and the body
  `{"error": {"name": …, "message": …}}`. Go by the name; the message is for a log, not for the person.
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
            "dsh.decision": { "kind": "KIND_QUESTION", "options": [{ "label": "Friday" }, { "label": "Saturday" }] }
          }
        }
      ]
    },
    "timestamp": "2026-12-23T02:28:21Z"
  },
  "metadata": { "dsh.task": { "title": "Trip to Kyoto", "botId": "researcher" } }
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

More messages, which the tests of both languages read, are in `protocol/fixtures/`.

## What a task is

- **Handed to a Bot**: what the SuperAgent gives to a Bot, from the moment it does until the Bot stops. Its title is the
  one the SuperAgent gave it, and its history what the Bot was told. When the same Bot is told more after it has stopped,
  that is another task with the same title, whose messages have the earlier one in `referenceTaskIds`.
- **The lead's own**: what you asked for, once it takes more than an answer. It opens when the lead of a space puts a
  member to work, and when any lead, the SuperAgent included, raises a decision or hands something over. It ends when the
  lead has nothing more to do, no member works and nothing waits for you. Its title is the first line of what you said
  last, at most 80 characters. An answer in words alone opens no task.
- What the members of a space split among themselves stays inside the lead's task.

## How it is built

- The methods are Remote methods of the plugin (`plugin/src/protocol/`), at `/api/dshShell/<method>` in dsh's web API,
  with the request as the argument `request`. `Sync` is a stream of the same service.
- What they answer from is in `plugin/src/records/`: spaces and tasks as proto JSON in dsh's storage. A change is told
  after it is written, so nobody hears of something that the next start of dsh won't know.
- `Sync` has no numbers yet: whoever loses it opens it again and reads the lists again.
- A deliverable's versions are copies in dsh's folder, `dsh-shell/deliverables/<artifactId>/<version>/`. The same path
  handed over again in the same space is the next version.
