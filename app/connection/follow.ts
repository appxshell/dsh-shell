// What a host has, kept current: its spaces, tasks, schedules and Bots, read once and then changed by what `Sync` tells. And what is said
// and done in the spaces, as it happens.

import { DSH_VERSION } from "@appxshell/dsh-protocol";
import { ListTasksResponseSchema, type Message, Role, type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import {
  type Activity,
  type Bot,
  BotsSchema,
  ListSpacesResponseSchema,
  type Memory,
  type Schedule,
  SchedulesSchema,
  type Space,
  type SpaceContents,
  type Step,
  type SyncFrame,
  SyncFrameSchema,
} from "@appxshell/dsh-protocol/dsh";
import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { batch, signal } from "nsh";

import { type Changes, type Connection, HostError } from "./index";

const FIRST_RETRY = 500;
const LONGEST_RETRY = 5000;
/** The most that the host gives at once. */
const PAGE = 100;

/** A host newer than this app can say more than this app knows. */
export const LENIENT = { ignoreUnknownFields: true };

/** What the lead of a space is doing. */
export interface Work {
  working: boolean;
  /** What it has begun last, until it says something. */
  step?: Step;
  /** The message that it is saying, as far as it has come. */
  saying: string;
  /** Why its last answer broke off. Empty when it didn't. */
  failure: string;
}

const IDLE: Work = { working: false, saying: "", failure: "" };

/** What the app shows of a host. The accessors are tracked where they are read. */
export interface Followed {
  host: Connection;
  /** The default Space first, then the newest first. `undefined` until they have been read. */
  spaces: () => Space[] | undefined;
  /** In no order. */
  tasks: () => Task[];
  /** What is done at set times, as the host orders it. */
  schedules: () => Schedule[];
  /** Those that come with the plugin first, then the person's, also those that are put away. */
  bots: () => Bot[];
  work: (spaceId: string) => Work;
  /** What the Bot that a task was handed to has begun last, while it is at it. */
  doing: (taskId: string) => Step | undefined;
  /** How often the stream has been opened. What was said while it wasn't has to be read. */
  opened: () => number;
  /** Hands on each message that is said from now on, in any space, until the function it returns is called. */
  onMessage: (hear: (message: Message) => void) => () => void;
  /** The same for what is in a space, whenever the person has changed it, here or on another device. */
  onContents: (hear: (contents: SpaceContents) => void) => () => void;
  /** And for a memory that an agent or the person has changed. */
  onMemory: (hear: (memory: Memory) => void) => () => void;
  /** Why nothing new comes now. What was read before stays. The host is asked again until it answers. */
  trouble: () => unknown;
  stop: () => void;
}

export function follow(host: Connection): Followed {
  const spaces = signal<Space[] | undefined>(undefined);
  const tasks = signal<Task[]>([]);
  const schedules = signal<Schedule[]>([]);
  const bots = signal<Bot[]>([]);
  const works = signal<Record<string, Work>>({});
  const doing = signal<Record<string, Step | undefined>>({});
  const opened = signal(0);
  const hearers = new Set<(message: Message) => void>();
  const contentsHearers = new Set<(contents: SpaceContents) => void>();
  const memoryHearers = new Set<(memory: Memory) => void>();
  const trouble = signal<unknown>(undefined);
  let changes: Changes | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let wait = FIRST_RETRY;

  const setWork = (spaceId: string, work: Work) => works.set({ ...works(), [spaceId]: work });

  const apply = (payload: SyncFrame["payload"]) => {
    if (payload.case === "space") spaces.set(withSpace(spaces() ?? [], payload.value));
    else if (payload.case === "contents") for (const hear of contentsHearers) hear(payload.value);
    else if (payload.case === "memory") for (const hear of memoryHearers) hear(payload.value);
    else if (payload.case === "schedules") schedules.set(payload.value.schedules);
    else if (payload.case === "bots") bots.set(payload.value.bots);
    else if (payload.case === "activity") {
      const { spaceId, taskId, now } = payload.value;
      if (taskId !== "") {
        if (now.case === "working") doing.set({ ...doing(), [taskId]: now.value.step });
        return;
      }
      setWork(spaceId, goingOn(works()[spaceId] ?? IDLE, payload.value));
    } else if (payload.case === "a2a" && payload.value.payload.case === "task") {
      const task = payload.value.payload.value;
      batch(() => {
        tasks.set([...tasks().filter(({ id }) => id !== task.id), task]);
        if (task.status?.state !== TaskState.WORKING) doing.set({ ...doing(), [task.id]: undefined });
      });
    } else if (payload.case === "a2a" && payload.value.payload.case === "message") {
      const message = payload.value.payload.value;
      // At once, or what has grown would show twice, or not at all for a moment.
      batch(() => {
        const work = works()[message.contextId];
        // What it hands over, or hands on, can come while it is saying something.
        const isSaid = isSpoken(message) && message.parts.some(({ content }) => content.case === "text");
        if (work && message.role === Role.AGENT && isSaid) setWork(message.contextId, { ...work, saying: "" });
        for (const hear of hearers) hear(message);
      });
    }
  };

  const run = async () => {
    const current = host.sync();
    changes = current;
    try {
      const first = frame(await current.next());
      if (first?.case !== "versions" || first.value.dsh !== DSH_VERSION) {
        throw new HostError("dshOtherVersionError", "The host speaks another version of the DSH protocol");
      }
      opened.set(opened() + 1);
      // After the stream is open, so that no change falls in between.
      const [readSpaces, readTasks, readSchedules, readBots] = await Promise.all([
        listSpaces(host),
        listTasks(host),
        listSchedules(host),
        listBots(host),
      ]);
      if (stopped) return;
      spaces.set(readSpaces);
      tasks.set(readTasks);
      schedules.set(readSchedules);
      bots.set(readBots);
      trouble.set(undefined);
      wait = FIRST_RETRY;
      // Until it ends or breaks off, which `stop` makes it do.
      for (;;) {
        // eslint-disable-next-line no-await-in-loop -- changes come one after the other
        const payload = frame(await current.next());
        if (payload === undefined) break;
        apply(payload);
      }
    } catch (error) {
      if (!stopped) trouble.set(error);
    }
    current.close();
    // The next stream begins with what each lead is doing then.
    works.set({});
    doing.set({});
    if (stopped) return;
    timer = setTimeout(() => void run(), wait);
    wait = Math.min(wait * 2, LONGEST_RETRY);
  };
  void run();

  return {
    host,
    spaces,
    tasks,
    schedules,
    bots,
    work: (spaceId) => works()[spaceId] ?? IDLE,
    doing: (taskId) => doing()[taskId],
    opened,
    onMessage(hear) {
      hearers.add(hear);
      return () => void hearers.delete(hear);
    },
    onContents(hear) {
      contentsHearers.add(hear);
      return () => void contentsHearers.delete(hear);
    },
    onMemory(hear) {
      memoryHearers.add(hear);
      return () => void memoryHearers.delete(hear);
    },
    trouble,
    stop() {
      stopped = true;
      clearTimeout(timer);
      changes?.close();
    },
  };
}

/** Whether somebody says something with it. The others stand for a task, or for work that is handed on. */
export const isSpoken = ({ parts, metadata }: Message) => parts.length > 0 && metadata?.["dsh.handoff"] === undefined;

function goingOn(work: Work, { now }: Activity): Work {
  switch (now.case) {
    case "working":
      return { ...IDLE, working: true, ...(now.value.step && { step: now.value.step }) };
    case "saying":
      return { working: true, saying: work.saying + now.value, failure: "" };
    case "idle":
      return { ...IDLE, failure: now.value.failure };
    case undefined:
      return work;
  }
}

/** What a frame tells, or `undefined` after the last. */
function frame(json: JsonValue | undefined): SyncFrame["payload"] | undefined {
  return json === undefined ? undefined : fromJson(SyncFrameSchema, json, LENIENT).payload;
}

/** Changed in its place, or new: after the default Space, which is always first. */
function withSpace(spaces: Space[], space: Space): Space[] {
  if (spaces.some(({ id }) => id === space.id)) return spaces.map((old) => (old.id === space.id ? space : old));
  return [...spaces.slice(0, 1), space, ...spaces.slice(1)];
}

async function listSpaces(host: Connection): Promise<Space[]> {
  return fromJson(ListSpacesResponseSchema, await host.call("ListSpaces", {}), LENIENT).spaces;
}

async function listSchedules(host: Connection): Promise<Schedule[]> {
  return fromJson(SchedulesSchema, await host.call("ListSchedules", {}), LENIENT).schedules;
}

async function listBots(host: Connection): Promise<Bot[]> {
  return fromJson(BotsSchema, await host.call("ListBots", {}), LENIENT).bots;
}

async function listTasks(host: Connection): Promise<Task[]> {
  const all: Task[] = [];
  let pageToken = "";
  do {
    // eslint-disable-next-line no-await-in-loop -- each page says where the next begins
    const answer = await host.call("ListTasks", {
      pageSize: PAGE,
      pageToken,
      historyLength: 0,
      // What was handed over is among them, in every version.
      includeArtifacts: true,
    });
    const page = fromJson(ListTasksResponseSchema, answer, LENIENT);
    all.push(...page.tasks);
    pageToken = page.nextPageToken;
  } while (pageToken !== "");
  return all;
}
