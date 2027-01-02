// The rules of the lists and of a lead's task. That dsh sets them off is walked in `tests/protocol.rs`.

import { expect, test } from "bun:test";

import { ListTasksRequestSchema, type Task, TaskState } from "@appxshell/dsh-protocol/a2a";
import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import type { DomainFacility } from "@deepseek-ai/dsh-storage-domain";

import { approval, questions } from "../src/decisions/parts.ts";
import { list } from "../src/protocol/list-tasks.ts";
import { Records } from "../src/records/index.ts";
import { open, told, waiting } from "../src/tasks/index.ts";
import { LeadWork } from "../src/tasks/lead-work.ts";

/** A dsh's storage that outlives the records on it, and fails to write when told to. */
function storage() {
  const tables = new Map<string, Map<string, unknown>>();
  const disk = { full: false };
  const table = (name: string) => {
    const rows = tables.get(name) ?? new Map<string, unknown>();
    tables.set(name, rows);
    const put = (key: string, value: unknown) =>
      disk.full ? Promise.reject(new Error("no space left")) : (rows.set(key, value), Promise.resolve());
    return { entries: () => [...rows].values(), put };
  };
  const domain = { table, close: () => Promise.resolve() };
  return { disk, facility: { open: () => Promise.resolve(domain) } as unknown as DomainFacility };
}

const never = (error: unknown) => {
  throw error;
};

function task(title: string, minute: number, state: TaskState, spaceId = "default"): Task {
  const made = told(open({ spaceId, title }), title);
  return { ...made, id: title, status: { ...made.status!, state, timestamp: timestampFromMs(minute * 60_000) } };
}

test("tasks are listed by when they last changed, a page at a time", () => {
  const tasks = [
    task("first", 1, TaskState.COMPLETED),
    task("third", 3, TaskState.WORKING),
    task("second", 2, TaskState.WORKING, "shop"),
  ];
  const ask = (request: MessageInitShape<typeof ListTasksRequestSchema>) =>
    list(tasks, create(ListTasksRequestSchema, request));
  const titles = (request: MessageInitShape<typeof ListTasksRequestSchema>) => ask(request).tasks.map(({ id }) => id);

  expect(titles({})).toEqual(["third", "second", "first"]);
  expect(titles({ contextId: "shop" })).toEqual(["second"]);
  expect(titles({ status: TaskState.WORKING })).toEqual(["third", "second"]);
  expect(titles({ statusTimestampAfter: timestampFromMs(2 * 60_000) })).toEqual(["third", "second"]);

  const page = ask({ pageSize: 2 });
  expect(page).toMatchObject({ totalSize: 3, pageSize: 2 });
  // One that is new since then doesn't move the next page.
  tasks.push(task("fourth", 4, TaskState.WORKING));
  const rest = ask({ pageSize: 2, pageToken: page.nextPageToken });
  expect(rest.tasks.map(({ id }) => id)).toEqual(["first"]);
  expect(rest.nextPageToken).toBe("");
});

test("a list leaves out what makes it long unless it is asked for", () => {
  const [short] = list([task("one", 1, TaskState.WORKING)], create(ListTasksRequestSchema, { historyLength: 0 })).tasks;
  expect(short?.history).toEqual([]);
  const [whole] = list([task("one", 1, TaskState.WORKING)], create(ListTasksRequestSchema)).tasks;
  expect(whole?.history).toHaveLength(1);
});

test("a lead's task lasts from the first member to the last, and waits while the person decides", async () => {
  const records = await Records.open(storage().facility, never);
  let idle = false;
  const lead = new LeadWork(records, { id: "shop", lead: "general" }, () => idle);
  const states = () => [...records.tasks()].map(({ status }) => status?.state);

  lead.asked = "Open the shop\nand tell everyone";
  lead.settle();
  expect(states()).toEqual([]);

  lead.begin();
  lead.begin();
  idle = true;
  lead.finish();
  expect(states()).toEqual([TaskState.WORKING]);

  lead.ask(questions("session/one", [{ id: "day", question: "Which day?" }]));
  lead.ask([approval("session/two", { toolName: "bash" }, "{}")]);
  lead.finish();
  expect(states()).toEqual([TaskState.INPUT_REQUIRED]);
  idle = false;
  lead.answered("session/one");
  expect(states()).toEqual([TaskState.INPUT_REQUIRED]);
  lead.answered("session/two");
  expect(states()).toEqual([TaskState.WORKING]);

  idle = true;
  lead.lastTurn = { kind: "error", error: { code: "UNKNOWN", message: "The model is away" } };
  lead.settle();
  const [ended] = records.tasks();
  expect(ended?.status).toMatchObject({
    state: TaskState.FAILED,
    message: { parts: [{ content: { value: "The model is away" } }] },
  });
  expect(ended?.metadata?.["dsh.task"]).toEqual({ title: "Open the shop", botId: "general" });

  // What comes next is another task. Only the person's own stop is a cancel.
  for (const lastTurn of [
    { kind: "completed" },
    { kind: "aborted", reason: { kind: "user" } },
    { kind: "aborted", reason: { kind: "disposed" } },
  ] as const) {
    lead.lastTurn = lastTurn;
    lead.begin();
    lead.finish();
  }
  expect(states()).toEqual([TaskState.FAILED, TaskState.COMPLETED, TaskState.CANCELED, TaskState.FAILED]);
});

test("a long ask is cut to a title without cutting a character in half", async () => {
  const records = await Records.open(storage().facility, never);
  const lead = new LeadWork(records, { id: "shop" }, () => false);
  lead.asked = "👨‍👩‍👧‍👦".repeat(100);
  const { title } = lead.begin().metadata?.["dsh.task"] as { title: string };
  expect(title).toBe(`${"👨‍👩‍👧‍👦".repeat(79)}…`);
});

test("what was under way when dsh stopped has failed, but for a question, which can still be answered", async () => {
  const { facility } = storage();
  const before = await Records.open(facility, never);
  const day = questions("session/one", [{ id: "day", question: "Which day?" }]);
  const leave = approval("session/two", { toolName: "bash" }, "{}");
  before.saveTask(task("done", 1, TaskState.COMPLETED));
  before.saveTask(task("busy", 2, TaskState.WORKING));
  before.saveTask(waiting(task("acting", 3, TaskState.WORKING), [leave]));
  before.saveTask(waiting(task("asking", 4, TaskState.WORKING), [...day, leave]));
  const after = await Records.open(facility, never);
  expect([...after.tasks()].map(({ id, status }) => [id, status?.state])).toEqual([
    ["done", TaskState.COMPLETED],
    ["busy", TaskState.FAILED],
    ["acting", TaskState.FAILED],
    ["asking", TaskState.INPUT_REQUIRED],
  ]);
  expect(after.task("asking")?.status?.message?.parts).toEqual(day);

  // The lead goes on with that task once it is answered.
  const lead = new LeadWork(after, { id: "default" }, () => true, "asking");
  lead.answered("session/one");
  expect(after.task("asking")?.status?.state).toBe(TaskState.COMPLETED);
});

test("a change that can't be written is reported, and still told", async () => {
  const { disk, facility } = storage();
  const failures: unknown[] = [];
  const records = await Records.open(facility, (error) => failures.push(error));
  const frames: (string | undefined)[] = [];
  records.changes.on("change", ({ payload }) => frames.push(payload.case));
  disk.full = true;
  records.saveTask(task("one", 1, TaskState.WORKING));
  await Bun.sleep(0);
  expect(failures).toHaveLength(1);
  expect(frames).toEqual(["a2a"]);
  expect(records.task("one")).toBeDefined();
});
