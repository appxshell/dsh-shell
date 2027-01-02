// What a host has, kept current: its spaces and tasks, read once and then changed by what `Sync` tells.

import { DSH_VERSION } from "@appxshell/dsh-protocol";
import { ListTasksResponseSchema, type Task } from "@appxshell/dsh-protocol/a2a";
import { ListSpacesResponseSchema, type Space, type SyncFrame, SyncFrameSchema } from "@appxshell/dsh-protocol/dsh";
import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { signal } from "nsh";

import { type Changes, type Connection, HostError } from "./index";

const FIRST_RETRY = 500;
const LONGEST_RETRY = 5000;
/** The most that the host gives at once. */
const PAGE = 100;

/** A host newer than this app can say more than this app knows. */
const LENIENT = { ignoreUnknownFields: true };

/** What the app shows of a host. The accessors are tracked where they are read. */
export interface Followed {
  /** The default Space first, then the newest first. `undefined` until they have been read. */
  spaces: () => Space[] | undefined;
  /** In no order. */
  tasks: () => Task[];
  /** Why nothing new comes now. What was read before stays. The host is asked again until it answers. */
  trouble: () => unknown;
  stop: () => void;
}

export function follow(host: Connection): Followed {
  const spaces = signal<Space[] | undefined>(undefined);
  const tasks = signal<Task[]>([]);
  const trouble = signal<unknown>(undefined);
  let changes: Changes | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let wait = FIRST_RETRY;

  const run = async () => {
    const current = host.sync();
    changes = current;
    try {
      const first = frame(await current.next());
      if (first?.case !== "versions" || first.value.dsh !== DSH_VERSION) {
        throw new HostError("dshOtherVersionError", "The host speaks another version of the DSH protocol");
      }
      // After the stream is open, so that no change falls in between.
      const [readSpaces, readTasks] = await Promise.all([listSpaces(host), listTasks(host)]);
      if (stopped) return;
      spaces.set(readSpaces);
      tasks.set(readTasks);
      trouble.set(undefined);
      wait = FIRST_RETRY;
      // Until it ends or breaks off, which `stop` makes it do.
      for (;;) {
        // eslint-disable-next-line no-await-in-loop -- changes come one after the other
        const payload = frame(await current.next());
        if (payload === undefined) break;
        if (payload.case === "space") spaces.set(withSpace(spaces() ?? [], payload.value));
        else if (payload.case === "a2a" && payload.value.payload.case === "task") {
          const task = payload.value.payload.value;
          tasks.set([...tasks().filter(({ id }) => id !== task.id), task]);
        }
      }
    } catch (error) {
      if (!stopped) trouble.set(error);
    }
    current.close();
    if (stopped) return;
    timer = setTimeout(() => void run(), wait);
    wait = Math.min(wait * 2, LONGEST_RETRY);
  };
  void run();

  return {
    spaces,
    tasks,
    trouble,
    stop() {
      stopped = true;
      clearTimeout(timer);
      changes?.close();
    },
  };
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

async function listTasks(host: Connection): Promise<Task[]> {
  const all: Task[] = [];
  let pageToken = "";
  do {
    // eslint-disable-next-line no-await-in-loop -- each page says where the next begins
    const answer = await host.call("ListTasks", { pageSize: PAGE, pageToken, historyLength: 0 });
    const page = fromJson(ListTasksResponseSchema, answer, LENIENT);
    all.push(...page.tasks);
    pageToken = page.nextPageToken;
  } while (pageToken !== "");
  return all;
}
