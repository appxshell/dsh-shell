// The DSH protocol's methods, as Remote methods of dsh: `/api/dshShell/<method>`, which the server calls for the apps.
// Requests and responses are proto JSON. What each does is in `docs/reference/protocol.md`.

import { on } from "node:events";

import { A2A_VERSION, DSH_VERSION } from "@appxshell/dsh-protocol";
import {
  GetTaskRequestSchema,
  ListTasksRequestSchema,
  ListTasksResponseSchema,
  TaskSchema,
} from "@appxshell/dsh-protocol/a2a";
import {
  ListDeliverablesRequestSchema,
  ListDeliverablesResponseSchema,
  ListSpacesRequestSchema,
  ListSpacesResponseSchema,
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
import { list, shorten } from "./list-tasks.ts";

declare module "@deepseek-ai/dsh-typert-protocol" {
  interface RemoteErrorDetailsMap {
    /** A2A's names for them. */
    InvalidParamsError: object;
    TaskNotFoundError: object;
  }
}

/** Also the methods' namespace. */
const SERVICE = "dshShell";

export const name = "dsh-shell:protocol";
export const inject = [...FOLLOWS, "storageDomain"];

export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const storage: DomainFacility = ctx.storageDomain;
  const records = await Records.open(storage, (error) => ctx.logger.error("A change can't be kept", error));
  follow(ctx, records);
  await ctx.plugin(Protocol, records);
  return () => records.close();
}

class Protocol extends TypertRemoteService {
  // dsh calls methods on a stand-in for this object, which has no way to a `#private` field.
  private readonly records: Records;

  constructor(ctx: Context, records: Records) {
    super(ctx, SERVICE);
    this.records = records;
    for (const method of ["GetTask", "ListDeliverables", "ListSpaces", "ListTasks"] as const) offer(this, method, {});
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

  async *Sync(signal: AbortSignal): AsyncIterable<JsonValue> {
    // From before the first frame, so that nothing is missed after it.
    const changes = on(this.records.changes, "change", { signal }) as AsyncIterable<[SyncFrame]>;
    const versions = { dsh: DSH_VERSION, a2a: A2A_VERSION };
    yield toJson(SyncFrameSchema, create(SyncFrameSchema, { payload: { case: "versions", value: versions } }));
    for await (const [frame] of changes) yield toJson(SyncFrameSchema, frame);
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
