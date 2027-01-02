// The DSH protocol's methods, as Remote methods of dsh: `/api/dshShell/<method>`, which the host calls for the apps.
// Requests and responses are proto JSON. What each does is in `docs/reference/protocol.md`.

import { on } from "node:events";

import { A2A_VERSION, DSH_VERSION } from "@appxshell/dsh-protocol";
import {
  GetTaskRequestSchema,
  ListTasksRequestSchema,
  ListTasksResponseSchema,
  Role,
  SendMessageRequestSchema,
  SendMessageResponseSchema,
  TaskSchema,
} from "@appxshell/dsh-protocol/a2a";
import {
  ListDeliverablesRequestSchema,
  ListDeliverablesResponseSchema,
  ListSpacesRequestSchema,
  ListSpacesResponseSchema,
  ListSpaceTimelineRequestSchema,
  ListSpaceTimelineResponseSchema,
  type Space,
  type SyncFrame,
  SyncFrameSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, type DescMessage, fromJson, type JsonValue, type MessageShape, toJson } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { DomainFacility } from "@deepseek-ai/dsh-storage-domain";
import { Remote, RemoteError, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";

import { latest } from "../deliverables/index.ts";
import { Records } from "../records/index.ts";
import { follow, inject as FOLLOWS } from "../tasks/follow.ts";
import { inject as SPEAKS, Timeline } from "../timeline/index.ts";
import { list, shorten } from "./list-tasks.ts";
import { sizeOfPage } from "./pages.ts";

declare module "@deepseek-ai/dsh-typert-protocol" {
  interface RemoteErrorDetailsMap {
    /** A2A's names for them. */
    ContentTypeNotSupportedError: object;
    InvalidParamsError: object;
    TaskNotFoundError: object;
    UnsupportedOperationError: object;
  }
}

/** Also the methods' namespace. */
const SERVICE = "dshShell";

export const name = "dsh-shell:protocol";
export const inject = [...new Set([...FOLLOWS, ...SPEAKS, "storageDomain"])];

export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const storage: DomainFacility = ctx.storageDomain;
  const records = await Records.open(storage, (error) => ctx.logger.error("A change can't be kept", error));
  follow(ctx, records);
  await ctx.use(Protocol, { records, timeline: new Timeline(ctx, records) });
  return () => records.close();
}

const METHODS = ["GetTask", "ListDeliverables", "ListSpaces", "ListSpaceTimeline", "ListTasks", "SendMessage"] as const;

class Protocol extends TypertRemoteService {
  // dsh calls methods on a stand-in for this object, which has no way to a `#private` field.
  private readonly records: Records;
  private readonly timeline: Timeline;

  constructor(ctx: Context, { records, timeline }: { records: Records; timeline: Timeline }) {
    super(ctx, SERVICE);
    this.records = records;
    this.timeline = timeline;
    for (const method of METHODS) offer(this, method, {});
    offer(this, "Sync", { mode: "stream" });
  }

  ListSpaces(request: JsonValue): JsonValue {
    parse(ListSpacesRequestSchema, request);
    return toJson(ListSpacesResponseSchema, create(ListSpacesResponseSchema, { spaces: this.records.spaces() }));
  }

  ListTasks(request: JsonValue): JsonValue {
    return toJson(ListTasksResponseSchema, list(this.records.tasks(), parse(ListTasksRequestSchema, request)));
  }

  GetTask(request: JsonValue): JsonValue {
    const { id, historyLength } = parse(GetTaskRequestSchema, request);
    const task = this.records.task(id);
    if (task === undefined) throw new RemoteError("TaskNotFoundError", `There is no task "${id}"`, {});
    return toJson(TaskSchema, shorten(task, historyLength));
  }

  ListDeliverables(request: JsonValue): JsonValue {
    const { spaceId } = parse(ListDeliverablesRequestSchema, request);
    const deliverables = latest(this.records.tasks(), spaceId);
    return toJson(ListDeliverablesResponseSchema, create(ListDeliverablesResponseSchema, { deliverables }));
  }

  async ListSpaceTimeline(request: JsonValue): Promise<JsonValue> {
    const { spaceId, pageSize, pageToken } = parse(ListSpaceTimelineRequestSchema, request);
    if (!/^\d*$/.test(pageToken)) throw new RemoteError("InvalidParamsError", "That pageToken isn't from here", {});
    const before = pageToken === "" ? undefined : Number(pageToken);
    const { messages, earlier } = await this.timeline.read(this.space(spaceId), sizeOfPage(pageSize), before);
    const nextPageToken = earlier === undefined ? "" : String(earlier);
    const response = create(ListSpaceTimelineResponseSchema, { messages, nextPageToken });
    return toJson(ListSpaceTimelineResponseSchema, response);
  }

  async SendMessage(request: JsonValue): Promise<JsonValue> {
    const { message } = parse(SendMessageRequestSchema, request);
    if (message === undefined || message.messageId === "" || message.role !== Role.USER) {
      throw new RemoteError("InvalidParamsError", "It takes a message of the person's, with an id", {});
    }
    const space = this.space(message.contextId);
    if (message.taskId !== "") {
      throw new RemoteError("UnsupportedOperationError", "A task's decision can't be answered here yet", {});
    }
    const texts = message.parts.map(({ content }) => {
      if (content.case === "text") return content.value;
      throw new RemoteError("ContentTypeNotSupportedError", "A message can only have text so far", {});
    });
    const text = texts.join("\n\n");
    if (text.trim() === "") throw new RemoteError("InvalidParamsError", "The message says nothing", {});
    await this.timeline.say(space, message.messageId, text);
    return toJson(SendMessageResponseSchema, create(SendMessageResponseSchema));
  }

  async *Sync(signal: AbortSignal): AsyncIterable<JsonValue> {
    // From before the first frame, so that nothing is missed after it.
    const changes = on(this.records.changes, "change", { signal }) as AsyncIterable<[SyncFrame]>;
    // At the same moment, so that nothing of it is told twice.
    const now = this.timeline.now();
    const versions = { dsh: DSH_VERSION, a2a: A2A_VERSION };
    yield toJson(SyncFrameSchema, create(SyncFrameSchema, { payload: { case: "versions", value: versions } }));
    for (const frame of now) yield toJson(SyncFrameSchema, frame);
    for await (const [frame] of changes) yield toJson(SyncFrameSchema, frame);
  }

  private space(id: string): Space {
    const space = this.records.space(id);
    if (space === undefined) throw new RemoteError("InvalidParamsError", `There is no space "${id}"`, {});
    return space;
  }
}

/**
 * What upstream's `@Remote` in front of the method does. dsh reads the names of a method's parameters in its source,
 * and can't in the form that Bun gives a decorated one.
 */
function offer(service: Protocol, method: string, options: { mode?: "stream" }): void {
  const context = {
    name: method,
    private: false,
    static: false,
    addInitializer: (mark: () => void) => mark.call(service),
  };
  // It looks at the method's name alone.
  Remote({ name: method, ...options })(
    () => undefined,
    context as ClassMethodDecoratorContext<Protocol, () => undefined>,
  );
}

function parse<Schema extends DescMessage>(schema: Schema, request: JsonValue | undefined): MessageShape<Schema> {
  try {
    // An app newer than this plugin can say more than this plugin knows.
    return fromJson(schema, request ?? {}, { ignoreUnknownFields: true });
  } catch (cause) {
    throw new RemoteError("InvalidParamsError", cause instanceof Error ? cause.message : String(cause), {}, { cause });
  }
}
