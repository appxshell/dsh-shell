// The DSH protocol's methods, as Remote methods of dsh: `/api/dshShell/<method>`, which the host calls for the apps.
// Requests and responses are proto JSON. What each does is in `docs/reference/protocol.md`.

import { on } from "node:events";

import { A2A_VERSION, DSH_VERSION } from "@appxshell/dsh-protocol";
import {
  CancelTaskRequestSchema,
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
  ArchiveBotRequestSchema,
  BotDraftSchema,
  type Bots,
  BotSchema,
  BotsSchema,
  CreateScheduleRequestSchema,
  type CreateSpaceRequest,
  CreateSpaceRequestSchema,
  DeleteMemoryRequestSchema,
  DeleteScheduleRequestSchema,
  EditMemoryRequestSchema,
  GetSpaceContentsRequestSchema,
  ListBotsRequestSchema,
  ListDeliverablesRequestSchema,
  ListDeliverablesResponseSchema,
  ListMemoryRequestSchema,
  ListMemoryResponseSchema,
  ListSchedulesRequestSchema,
  ListSpaceActivityRequestSchema,
  ListSpaceActivityResponseSchema,
  ListSpacesRequestSchema,
  ListSpacesResponseSchema,
  ListSpaceTimelineRequestSchema,
  ListSpaceTimelineResponseSchema,
  type Memory,
  MemorySchema,
  OpenFileRequestSchema,
  OpenFileResponseSchema,
  RemoveMcpServerRequestSchema,
  RemoveSkillRequestSchema,
  RenderPreviewRequestSchema,
  RenderPreviewResponseSchema,
  RunScheduleRequestSchema,
  SaveSkillRequestSchema,
  type Schedules as AllSchedules,
  ScheduleSchema,
  SchedulesSchema,
  type Space,
  type SpaceContents,
  SpaceContentsSchema,
  SpaceSchema,
  type SyncFrame,
  SyncFrameSchema,
  UpdateScheduleRequestSchema,
} from "@appxshell/dsh-protocol/dsh";
import { create, type DescMessage, fromJson, type JsonValue, type MessageShape, toJson } from "@bufbuild/protobuf";
import type { Context } from "@deepseek-ai/cordis";
import type { DomainFacility } from "@deepseek-ai/dsh-storage-domain";
import { Remote, RemoteError, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";

import type { Names } from "../activity/steps.ts";
import { equip, inject as EQUIPS } from "../contents/equip.ts";
import { Contents, inject as HOLDS } from "../contents/index.ts";
import { Decisions, inject as DECIDES } from "../decisions/index.ts";
import { answerIn } from "../decisions/parts.ts";
import { Files, inject as READS } from "../deliverables/files.ts";
import { latest } from "../deliverables/index.ts";
import { Delivery, inject as DELIVERS } from "../delivery/index.ts";
import { SERVICE as DELIVERY } from "../delivery/tool.ts";
import { inject as KEEPS, Memories } from "../memory/index.ts";
import { SERVICE as MEMORY } from "../memory/tools.ts";
import { Records } from "../records/index.ts";
import type { Roster } from "../roster/roster.ts";
import { SERVICE as ROSTER } from "../roster/tools.ts";
import { inject as TIMES, Schedules } from "../schedules/index.ts";
import { SERVICE as SCHEDULES } from "../schedules/tools.ts";
import { createSpace, inject as MAKES } from "../spaces/create.ts";
import { DEFAULT_SPACE } from "../spaces/index.ts";
import { inject as SETTLES, settleIn } from "../spaces/place.ts";
import { Control, inject as CONTROLS } from "../tasks/control.ts";
import { follow, inject as FOLLOWS } from "../tasks/follow.ts";
import { sessionOf } from "../tasks/handed-work.ts";
import { hasEnded } from "../tasks/index.ts";
import { inject as SPEAKS, Timeline } from "../timeline/index.ts";
import { list, shorten } from "./list-tasks.ts";
import { sizeOfPage } from "./pages.ts";

declare module "@deepseek-ai/dsh-typert-protocol" {
  interface RemoteErrorDetailsMap {
    /** A2A's names for them. */
    ContentTypeNotSupportedError: object;
    InvalidParamsError: object;
    TaskNotCancelableError: object;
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

export const name = "dsh-shell:protocol";
export const inject = [
  ...new Set([
    ...FOLLOWS,
    ...DECIDES,
    ...SPEAKS,
    ...DELIVERS,
    ...HOLDS,
    ...EQUIPS,
    ...KEEPS,
    ...READS,
    ...MAKES,
    ...SETTLES,
    ...CONTROLS,
    ...TIMES,
    ROSTER,
    "storageDomain",
  ]),
];

export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const storage: DomainFacility = ctx.storageDomain;
  const records = await Records.open(storage, (error) => ctx.logger.error("A change can't be kept", error));
  const contents = await Contents.open(ctx);
  contents.changes.on("change", (now) => records.changes.emit("change", contentsFrame(now)));
  const roster = ctx[ROSTER];
  const tellBots = (now: Bots) => records.changes.emit("change", botsFrame(now));
  roster.changes.on("change", tellBots);
  const memories = new Memories(ctx, records);
  memories.changes.on("change", (now) => records.changes.emit("change", memoryFrame(now)));
  ctx.provide(MEMORY, memories);
  const schedules = new Schedules(ctx, records);
  schedules.changes.on("change", (now) => records.changes.emit("change", schedulesFrame(now)));
  ctx.provide(SCHEDULES, schedules);
  const bringTo = equip(ctx, contents);
  const joining = new Set<string>();
  const atWork = follow(ctx, { records, schedules, joining });
  const decisions = new Decisions(ctx, atWork.leadOf);
  const namesIn = (spaceId: string): Names => {
    const { mcpServers, skills } = contents.of(spaceId).contents;
    const title = (those: { id: string; title: string }[], id: string) =>
      those.find((one) => one.id === id)?.title ?? id;
    return {
      space: (id) => records.space(id)?.title ?? "",
      server: (id) => title(mcpServers, id),
      skill: (id) => title(skills, id),
    };
  };
  const timeline = new Timeline(ctx, { records, atWork, namesIn });
  const control = new Control(ctx, records, atWork);
  const files = new Files(ctx, () => records.tasks());
  ctx.provide(DELIVERY, new Delivery(ctx, records));
  settleIn(ctx, records);
  const make = (request: CreateSpaceRequest) => createSpace(ctx, { records, timeline, joining }, request);
  await ctx.use(Protocol, {
    records,
    contents,
    memories,
    roster,
    schedules,
    bringTo,
    decisions,
    control,
    timeline,
    make,
    files,
  });
  return async () => {
    roster.changes.off("change", tellBots);
    await Promise.all([records.close(), contents.close()]);
  };
}

const METHODS = [
  "AddMcpServer",
  "ArchiveBot",
  "CancelTask",
  "CreateSchedule",
  "CreateSpace",
  "DeleteMemory",
  "DeleteSchedule",
  "EditMemory",
  "GetSpaceContents",
  "GetTask",
  "ListBots",
  "ListDeliverables",
  "ListMemory",
  "ListSchedules",
  "ListSpaceActivity",
  "ListSpaces",
  "ListSpaceTimeline",
  "ListTasks",
  "OpenFile",
  "RemoveMcpServer",
  "RemoveSkill",
  "RenderPreview",
  "RunSchedule",
  "SaveBot",
  "SaveSkill",
  "SendMessage",
  "UpdateSchedule",
] as const;

interface Parts {
  records: Records;
  contents: Contents;
  memories: Memories;
  roster: Roster;
  schedules: Schedules;
  /** Brings a change in a Space to the agents at work there. */
  bringTo: (spaceId: string) => Promise<void>;
  decisions: Decisions;
  control: Control;
  timeline: Timeline;
  /** Makes a Space for a matter. */
  make: (request: CreateSpaceRequest) => Promise<Space>;
  files: Files;
}

class Protocol extends TypertRemoteService {
  // dsh calls methods on a stand-in for this object, which has no way to a `#private` field.
  private readonly records: Records;
  private readonly contents: Contents;
  private readonly memories: Memories;
  private readonly roster: Roster;
  private readonly schedules: Schedules;
  private readonly bringTo: Parts["bringTo"];
  private readonly decisions: Decisions;
  private readonly control: Control;
  private readonly timeline: Timeline;
  private readonly make: Parts["make"];
  private readonly files: Files;

  constructor(
    ctx: Context,
    { records, contents, memories, roster, schedules, bringTo, decisions, control, timeline, make, files }: Parts,
  ) {
    super(ctx, SERVICE);
    this.records = records;
    this.contents = contents;
    this.memories = memories;
    this.roster = roster;
    this.schedules = schedules;
    this.bringTo = bringTo;
    this.decisions = decisions;
    this.control = control;
    this.timeline = timeline;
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

  async CancelTask(request: JsonValue): Promise<JsonValue> {
    const { id } = parse(CancelTaskRequestSchema, request);
    return toJson(TaskSchema, await this.control.stop(this.task(id)));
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
    const before = placeIn(pageToken);
    const { messages, earlier } = await this.timeline.read(this.space(spaceId), sizeOfPage(pageSize), before);
    const nextPageToken = earlier === undefined ? "" : String(earlier);
    const response = create(ListSpaceTimelineResponseSchema, { messages, nextPageToken });
    return toJson(ListSpaceTimelineResponseSchema, response);
  }

  async ListSpaceActivity(request: JsonValue): Promise<JsonValue> {
    const { spaceId, pageSize, pageToken } = parse(ListSpaceActivityRequestSchema, request);
    const before = placeIn(pageToken);
    const { steps, earlier } = await this.timeline.steps(this.space(spaceId), sizeOfPage(pageSize), before);
    const nextPageToken = earlier === undefined ? "" : String(earlier);
    const response = create(ListSpaceActivityResponseSchema, { steps, nextPageToken });
    return toJson(ListSpaceActivityResponseSchema, response);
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

  ListMemory(request: JsonValue): JsonValue {
    const { card } = parse(ListMemoryRequestSchema, request);
    const all = card === "" ? this.memories.cards() : [card];
    const memories = all.map((one) => this.memories.of(one)).filter(({ entries }) => card !== "" || entries.length > 0);
    return toJson(ListMemoryResponseSchema, create(ListMemoryResponseSchema, { memories }));
  }

  EditMemory(request: JsonValue): JsonValue {
    const { card, entryId, text } = parse(EditMemoryRequestSchema, request);
    return toJson(MemorySchema, this.memories.keep(card, text, entryId));
  }

  DeleteMemory(request: JsonValue): JsonValue {
    const { card, entryIds } = parse(DeleteMemoryRequestSchema, request);
    return toJson(MemorySchema, this.memories.drop(card, entryIds));
  }

  ListBots(request: JsonValue): JsonValue {
    parse(ListBotsRequestSchema, request);
    return toJson(BotsSchema, this.roster.all());
  }

  async SaveBot(request: JsonValue): Promise<JsonValue> {
    return toJson(BotSchema, await this.roster.save(parse(BotDraftSchema, request)));
  }

  async ArchiveBot(request: JsonValue): Promise<JsonValue> {
    const { botId, archived } = parse(ArchiveBotRequestSchema, request);
    return toJson(BotSchema, await this.roster.archive(botId, archived));
  }

  async ListSchedules(request: JsonValue): Promise<JsonValue> {
    parse(ListSchedulesRequestSchema, request);
    return toJson(SchedulesSchema, await this.schedules.list());
  }

  async CreateSchedule(request: JsonValue): Promise<JsonValue> {
    return toJson(ScheduleSchema, await this.schedules.create(parse(CreateScheduleRequestSchema, request)));
  }

  async UpdateSchedule(request: JsonValue): Promise<JsonValue> {
    return toJson(ScheduleSchema, await this.schedules.update(parse(UpdateScheduleRequestSchema, request)));
  }

  async RunSchedule(request: JsonValue): Promise<JsonValue> {
    return toJson(ScheduleSchema, await this.schedules.run(parse(RunScheduleRequestSchema, request).scheduleId));
  }

  async DeleteSchedule(request: JsonValue): Promise<JsonValue> {
    await this.schedules.delete(parse(DeleteScheduleRequestSchema, request).scheduleId);
    return {};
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
    const { taskId, parts } = message;
    if (taskId === "") await this.say(message);
    else if (parts.some((part) => answerIn(part) !== undefined)) await this.reply(message);
    else await this.sayAbout(message);
    return toJson(SendMessageResponseSchema, create(SendMessageResponseSchema));
  }

  private async say(message: Message): Promise<void> {
    const space = this.space(message.contextId);
    const text = wordsIn(message);
    const [about] = message.referenceTaskIds.map((id) => this.task(id));
    // What a lead did itself it goes on with in its Space, like with anything else.
    if (about === undefined || sessionOf(about) === undefined) await this.timeline.say(space, message.messageId, text);
    else await this.control.say(about, message.messageId, text);
  }

  private async sayAbout(message: Message): Promise<void> {
    const task = this.taskOf(message);
    if (hasEnded(task)) {
      const how = "An ended task takes no messages. One without a taskId that refers to it starts the next";
      throw new RemoteError("UnsupportedOperationError", how, {});
    }
    await this.control.say(task, message.messageId, wordsIn(message));
  }

  private async reply(message: Message): Promise<void> {
    await this.decisions.reply(this.taskOf(message), message.parts);
  }

  private taskOf({ taskId, contextId }: Message): Task {
    const task = this.task(taskId);
    // A2A lets a message to a task leave out where the task is.
    if (contextId !== "" && contextId !== task.contextId) {
      throw new RemoteError("InvalidParamsError", "The task is in another space", {});
    }
    return task;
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

/** What a message of the person's says. */
function wordsIn({ parts }: Message): string {
  const texts = parts.map(({ content }) => {
    if (content.case === "text") return content.value;
    throw new RemoteError("ContentTypeNotSupportedError", "A message can only have text so far", {});
  });
  const text = texts.join("\n\n");
  if (text.trim() === "") throw new RemoteError("InvalidParamsError", "The message says nothing", {});
  return text;
}

/** The place in a log that a page's token stands for. None for the latest page. */
function placeIn(pageToken: string): number | undefined {
  if (!/^\d*$/.test(pageToken)) throw new RemoteError("InvalidParamsError", "That pageToken isn't from here", {});
  return pageToken === "" ? undefined : Number(pageToken);
}

function contentsFrame(value: SpaceContents): SyncFrame {
  return create(SyncFrameSchema, { payload: { case: "contents", value } });
}

function memoryFrame(value: Memory): SyncFrame {
  return create(SyncFrameSchema, { payload: { case: "memory", value } });
}

function schedulesFrame(value: AllSchedules): SyncFrame {
  return create(SyncFrameSchema, { payload: { case: "schedules", value } });
}

function botsFrame(value: Bots): SyncFrame {
  return create(SyncFrameSchema, { payload: { case: "bots", value } });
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
