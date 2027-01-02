// The DSH protocol's methods, as Remote methods of dsh: `/api/dshShell/<method>`, which the host calls for the apps.
// Requests and responses are proto JSON. What each does is in `docs/reference/protocol.md`.

import { on } from "node:events";

import { A2A_VERSION, DSH_VERSION } from "@appxshell/dsh-protocol";
import {
  GetTaskRequestSchema,
  ListTasksRequestSchema,
  ListTasksResponseSchema,
  type Message,
  Role,
  SendMessageRequestSchema,
  SendMessageResponseSchema,
  type Task,
  TaskSchema,
} from "@appxshell/dsh-protocol/a2a";
import {
  AddMcpServerRequestSchema,
  type CreateSpaceRequest,
  CreateSpaceRequestSchema,
  GetSpaceContentsRequestSchema,
  ListDeliverablesRequestSchema,
  ListDeliverablesResponseSchema,
  ListSpacesRequestSchema,
  ListSpacesResponseSchema,
  ListSpaceTimelineRequestSchema,
  ListSpaceTimelineResponseSchema,
  MentionsSchema,
  OpenFileRequestSchema,
  OpenFileResponseSchema,
  RemoveMcpServerRequestSchema,
  RemoveSkillRequestSchema,
  RenderPreviewRequestSchema,
  RenderPreviewResponseSchema,
  SaveSkillRequestSchema,
  type Space,
  type SpaceContents,
  SpaceContentsSchema,
  SpaceSchema,
  type SyncFrame,
  SyncFrameSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, type DescMessage, fromJson, type JsonValue, type MessageShape, toJson } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { DomainFacility } from "@deepseek-ai/dsh-storage-domain";
import { Remote, RemoteError, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";

import { equip, inject as EQUIPS } from "../contents/equip.ts";
import { Contents, inject as HOLDS } from "../contents/index.ts";
import { Decisions, inject as DECIDES } from "../decisions/index.ts";
import { Files, inject as READS } from "../deliverables/files.ts";
import { latest } from "../deliverables/index.ts";
import { Delivery, inject as DELIVERS } from "../delivery/index.ts";
import { SERVICE as DELIVERY } from "../delivery/tool.ts";
import { inject as ADDRESSES, Members } from "../members/index.ts";
import { Records } from "../records/index.ts";
import { type BotId, botIn } from "../roster/bots.ts";
import { createSpace, inject as MAKES } from "../spaces/create.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { inject as SETTLES, settleIn } from "../spaces/place.ts";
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
    /** Our own. */
    dshFolderNotAllowedError: object;
    dshNoFileError: object;
    dshNoFolderError: object;
    dshNoPreviewError: object;
    dshNotWaitingError: object;
    dshServerFailedError: object;
  }
}

/** Also the methods' namespace. */
const SERVICE = "dshShell";

/** How many messages a member is told of that were said in its Space before it was written to. */
const TOLD = 20;

export const name = "dsh-shell:protocol";
export const inject = [
  ...new Set([
    ...FOLLOWS,
    ...DECIDES,
    ...SPEAKS,
    ...ADDRESSES,
    ...DELIVERS,
    ...HOLDS,
    ...EQUIPS,
    ...READS,
    ...MAKES,
    ...SETTLES,
    "storageDomain",
  ]),
];

export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const storage: DomainFacility = ctx.storageDomain;
  const records = await Records.open(storage, (error) => ctx.logger.error("A change can't be kept", error));
  const contents = await Contents.open(ctx);
  contents.changes.on("change", (now) => records.changes.emit("change", contentsFrame(now)));
  const bringTo = equip(ctx, contents);
  const joining = new Set<string>();
  const workOf = follow(ctx, records, joining);
  const decisions = new Decisions(ctx, workOf);
  const timeline = new Timeline(ctx, records);
  const saidIn = async (space: Space) => (await timeline.read(space, TOLD)).messages;
  const members = new Members(ctx, { joining, workOf, saidIn });
  const files = new Files(ctx, () => records.tasks());
  ctx.provide(DELIVERY, new Delivery(ctx, records));
  settleIn(ctx, records);
  const make = (request: CreateSpaceRequest) => createSpace(ctx, { records, timeline, members }, request);
  await ctx.use(Protocol, { records, contents, bringTo, decisions, timeline, members, make, files });
  return async () => {
    await Promise.all([records.close(), contents.close()]);
  };
}

const METHODS = [
  "AddMcpServer",
  "CreateSpace",
  "GetSpaceContents",
  "GetTask",
  "ListDeliverables",
  "ListSpaces",
  "ListSpaceTimeline",
  "ListTasks",
  "OpenFile",
  "RemoveMcpServer",
  "RemoveSkill",
  "RenderPreview",
  "SaveSkill",
  "SendMessage",
] as const;

interface Parts {
  records: Records;
  contents: Contents;
  /** Brings a change in a Space to the agents at work there. */
  bringTo: (spaceId: string) => Promise<void>;
  decisions: Decisions;
  timeline: Timeline;
  members: Members;
  /** Makes a Space for a matter. */
  make: (request: CreateSpaceRequest) => Promise<Space>;
  files: Files;
}

class Protocol extends TypertRemoteService {
  // dsh calls methods on a stand-in for this object, which has no way to a `#private` field.
  private readonly records: Records;
  private readonly contents: Contents;
  private readonly bringTo: Parts["bringTo"];
  private readonly decisions: Decisions;
  private readonly timeline: Timeline;
  private readonly members: Members;
  private readonly make: Parts["make"];
  private readonly files: Files;

  constructor(ctx: Context, { records, contents, bringTo, decisions, timeline, members, make, files }: Parts) {
    super(ctx, SERVICE);
    this.records = records;
    this.contents = contents;
    this.bringTo = bringTo;
    this.decisions = decisions;
    this.timeline = timeline;
    this.members = members;
    this.make = make;
    this.files = files;
    for (const method of METHODS) offer(this, method, {});
    offer(this, "Sync", { mode: "stream" });
  }

  ListSpaces(request: JsonValue): JsonValue {
    parse(ListSpacesRequestSchema, request);
    return toJson(ListSpacesResponseSchema, create(ListSpacesResponseSchema, { spaces: this.records.spaces() }));
  }

  async CreateSpace(request: JsonValue): Promise<JsonValue> {
    return toJson(SpaceSchema, await this.make(parse(CreateSpaceRequestSchema, request)));
  }

  ListTasks(request: JsonValue): JsonValue {
    return toJson(ListTasksResponseSchema, list(this.records.tasks(), parse(ListTasksRequestSchema, request)));
  }

  GetTask(request: JsonValue): JsonValue {
    const { id, historyLength } = parse(GetTaskRequestSchema, request);
    return toJson(TaskSchema, shorten(this.task(id), historyLength));
  }

  ListDeliverables(request: JsonValue): JsonValue {
    const { spaceId } = parse(ListDeliverablesRequestSchema, request);
    const deliverables = latest(this.records.tasks(), spaceId);
    return toJson(ListDeliverablesResponseSchema, create(ListDeliverablesResponseSchema, { deliverables }));
  }

  async OpenFile(request: JsonValue): Promise<JsonValue> {
    const { url, offset } = parse(OpenFileRequestSchema, request);
    if (offset < 0n) throw new RemoteError("InvalidParamsError", "A file has nothing before its start", {});
    const { data, size } = await this.files.read(url, Number(offset));
    return toJson(OpenFileResponseSchema, create(OpenFileResponseSchema, { data, size: BigInt(size) }));
  }

  async RenderPreview(request: JsonValue): Promise<JsonValue> {
    const { url, page } = parse(RenderPreviewRequestSchema, request);
    const preview = await this.files.render(url, page === 0 ? 1 : page);
    return toJson(RenderPreviewResponseSchema, create(RenderPreviewResponseSchema, preview));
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

  GetSpaceContents(request: JsonValue): JsonValue {
    const { id } = this.matter(parse(GetSpaceContentsRequestSchema, request).spaceId);
    return toJson(SpaceContentsSchema, this.contents.of(id).contents);
  }

  AddMcpServer(request: JsonValue): Promise<JsonValue> {
    const asked = parse(AddMcpServerRequestSchema, request);
    return this.changed(asked.spaceId, () => this.contents.addServer(asked));
  }

  RemoveMcpServer(request: JsonValue): Promise<JsonValue> {
    const { spaceId, serverId } = parse(RemoveMcpServerRequestSchema, request);
    return this.changed(spaceId, () => this.contents.removeServer(spaceId, serverId));
  }

  SaveSkill(request: JsonValue): Promise<JsonValue> {
    const { spaceId, skill } = parse(SaveSkillRequestSchema, request);
    if (skill === undefined) throw new RemoteError("InvalidParamsError", "There is no skill in it", {});
    return this.changed(spaceId, () => this.contents.saveSkill(spaceId, skill));
  }

  RemoveSkill(request: JsonValue): Promise<JsonValue> {
    const { spaceId, skillId } = parse(RemoveSkillRequestSchema, request);
    return this.changed(spaceId, () => this.contents.removeSkill(spaceId, skillId));
  }

  private async changed(spaceId: string, change: () => Promise<SpaceContents>): Promise<JsonValue> {
    this.matter(spaceId);
    const now = await change();
    await this.bringTo(spaceId);
    return toJson(SpaceContentsSchema, now);
  }

  async SendMessage(request: JsonValue): Promise<JsonValue> {
    const { message } = parse(SendMessageRequestSchema, request);
    if (message === undefined || message.messageId === "" || message.role !== Role.USER) {
      throw new RemoteError("InvalidParamsError", "It takes a message of the person's, with an id", {});
    }
    if (message.taskId === "") await this.say(message);
    else await this.reply(message);
    return toJson(SendMessageResponseSchema, create(SendMessageResponseSchema));
  }

  private async say(message: Message): Promise<void> {
    const space = this.space(message.contextId);
    const texts = message.parts.map(({ content }) => {
      if (content.case === "text") return content.value;
      throw new RemoteError("ContentTypeNotSupportedError", "A message can only have text so far", {});
    });
    const text = texts.join("\n\n");
    if (text.trim() === "") throw new RemoteError("InvalidParamsError", "The message says nothing", {});
    const bots = mentionedIn(message);
    // The lead of a Space knows what everybody there does. And the SuperAgent hands out work itself.
    if (space.id === DEFAULT_SPACE || bots.length === 0 || bots.some((bot) => bot === space.leadBotId)) {
      await this.timeline.say(space, message.messageId, text);
    } else {
      await this.members.say(space, message.messageId, text, bots);
    }
  }

  private async reply({ taskId, contextId, parts }: Message): Promise<void> {
    const task = this.task(taskId);
    // A2A lets a message to a task leave out where the task is.
    if (contextId !== "" && contextId !== task.contextId) {
      throw new RemoteError("InvalidParamsError", "The task is in another space", {});
    }
    await this.decisions.reply(task, parts);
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

  private task(id: string): Task {
    const task = this.records.task(id);
    if (task === undefined) throw new RemoteError("TaskNotFoundError", `There is no task "${id}"`, {});
    return task;
  }

  private space(id: string): Space {
    const space = this.records.space(id);
    if (space === undefined) throw new RemoteError("InvalidParamsError", `There is no space "${id}"`, {});
    return space;
  }

  /** A space of one matter, which alone can have contents. */
  private matter(id: string): Space {
    if (id === DEFAULT_SPACE) {
      throw new RemoteError("UnsupportedOperationError", "The default Space has no MCP servers or skills", {});
    }
    return this.space(id);
  }
}

/** The Bots that a message of the person's is for, when it isn't for the lead. */
function mentionedIn({ metadata }: Message): BotId[] {
  const { botIds } = parse(MentionsSchema, metadata?.["dsh.mentions"]);
  return [...new Set(botIds.map(botIn))];
}

function contentsFrame(value: SpaceContents): SyncFrame {
  return create(SyncFrameSchema, { payload: { case: "contents", value } });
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
