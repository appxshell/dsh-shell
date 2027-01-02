// A host in the app's own process with work under way, for the tests of a task's story, of stopping it, and of what a lead
// did: the app's pages. The Bot answers a moment after something is said to it, and once it has ended goes on with
// another task. What the SuperAgent does goes on by itself.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

const SUPERAGENT = { kind: "KIND_SUPERAGENT" };
const HUMAN = { kind: "KIND_HUMAN" };
const RESEARCHER = { kind: "KIND_BOT", botId: "researcher", displayName: "Researcher" };
const AT = "2026-12-23T02:00:00Z";

const SPENT = { cny: 0.204, usd: 0.0296, tokens: "180000" };

const message = (messageId: string, who: JsonValue, text: string, more: Record<string, JsonValue> = {}) => ({
  messageId,
  contextId: "default",
  role: who === HUMAN ? "ROLE_USER" : "ROLE_AGENT",
  parts: [{ text }],
  metadata: { "dsh.participant": who, "dsh.time": AT, ...more },
});

interface Task {
  id: string;
  contextId: string;
  status: { state: string; timestamp: string; message?: JsonValue };
  history: JsonValue[];
  artifacts: JsonValue[];
  metadata: JsonValue;
}

const handedOut = (id: string, title: string, state: string): Task => ({
  id,
  contextId: "default",
  status: { state, timestamp: AT },
  history: [message(`${id}-handed`, SUPERAGENT, `Look into: ${title}`, { "dsh.handoff": { to: RESEARCHER, title } })],
  artifacts: [],
  metadata: { "dsh.task": { title, botId: "researcher", messageId: `${id}-card`, startedAt: AT, spent: SPENT } },
});

const tasks = new Map<string, Task>(
  [
    handedOut("visa", "Visa rules for Tokyo", "TASK_STATE_WORKING"),
    {
      ...handedOut("trains", "Night trains", "TASK_STATE_COMPLETED"),
      artifacts: [{ artifactId: "words", parts: [{ text: "There are **two** night trains." }] }],
    },
    {
      ...handedOut("hotel", "Hotels near the station", "TASK_STATE_FAILED"),
      status: {
        state: "TASK_STATE_FAILED",
        timestamp: AT,
        message: { messageId: "why", parts: [{ text: "no credit" }] },
      },
    },
    handedOut("late", "Flights", "TASK_STATE_WORKING"),
  ].map((task) => [task.id, task]),
);

const card = (taskId: string) => ({ messageId: `${taskId}-card`, contextId: "default", taskId, role: "ROLE_AGENT" });

const timeline: JsonValue[] = [
  message("ask", HUMAN, "Help me plan a trip to Tokyo"),
  card("visa"),
  card("trains"),
  message("out", SUPERAGENT, "Find out when they leave.", { "dsh.handoff": { to: RESEARCHER, title: "Night trains" } }),
  message("back", RESEARCHER, "Two of them, at nine and ten.", {
    "dsh.handoff": { to: SUPERAGENT, outcome: "TASK_STATE_COMPLETED" },
  }),
  message("said", SUPERAGENT, "There are two night trains."),
];

const step = (id: number, kind: string, more: Record<string, JsonValue> = {}) => ({
  id: `default/${id}`,
  at: AT,
  kind: `KIND_${kind}`,
  ...more,
});

const LATEST = [
  step(99, "WROTE_TO_SPACE", { about: "When do they leave?", whom: "Trip to Kyoto" }),
  step(98, "GOT_WORK_BACK", { whom: "Researcher" }),
  step(97, "HANDED_WORK", { about: "Night trains", whom: "Researcher" }),
  step(96, "RAN_COMMAND", { about: "Write the sign", failed: true }),
  step(95, "RAN_COMMAND", { about: "Write the sign", verdict: "VERDICT_ALLOWED" }),
  ...Array.from({ length: 30 }, (_, at) => step(90 - at, "READ_PAGE", { about: `example.com/${at}` })),
];
const EARLIER = [step(1, "SEARCHED_WEB", { about: "night trains to Tokyo" })];

const queued: JsonValue[] = [
  { versions: { dsh: "v1", a2a: "1.0" } },
  { activity: { spaceId: "default", working: { step: step(100, "SEARCHED_WEB", { about: "cherry blossom" }) } } },
  {
    activity: {
      spaceId: "default",
      taskId: "visa",
      working: { step: step(7, "READ_PAGE", { about: "mofa.go.jp/visa" }) },
    },
  },
];
let wake: (() => void) | undefined;
const tell = (frame: JsonValue) => {
  queued.push(frame);
  wake?.();
};
const save = (task: Task) => {
  tasks.set(task.id, task);
  tell({ a2a: { task: task as unknown as JsonValue } });
};
const ended = (task: Task, state: string): Task => ({ ...task, status: { state, timestamp: AT } });

const taskOf = (id: JsonValue | undefined): Task => {
  const task = typeof id === "string" ? tasks.get(id) : undefined;
  if (task === undefined) throw new HostError("TaskNotFoundError", "no such task");
  return task;
};

let losing = true;

function hear({ message: said }: Request): JsonValue {
  const words = said as { messageId: string; taskId?: string; referenceTaskIds?: string[]; parts: { text: string }[] };
  const text = words.parts[0]?.text ?? "";
  if (text === "Lose this" && losing) {
    losing = false;
    throw new HostError("InternalError", "it was lost");
  }
  const mine = message(words.messageId, HUMAN, text);
  const [earlier] = words.referenceTaskIds ?? [];
  const task = earlier === undefined ? taskOf(words.taskId) : { ...taskOf(earlier), id: `${earlier}-2`, artifacts: [] };
  const before = earlier === undefined ? task.history : [];
  const now = { ...task, status: { state: "TASK_STATE_WORKING", timestamp: AT }, history: [...before, mine] };
  setTimeout(() => save(now), 200);
  setTimeout(() => {
    save({ ...now, history: [...now.history, message(`${words.messageId}-answer`, RESEARCHER, `Will do: ${text}`)] });
  }, 400);
  return {};
}

function cancel({ id }: Request): JsonValue {
  const task = taskOf(id);
  if (task.id === "late") {
    save(ended(task, "TASK_STATE_COMPLETED"));
    throw new HostError("TaskNotCancelableError", "it has ended");
  }
  save(ended(task, "TASK_STATE_CANCELED"));
  return tasks.get(task.id) as unknown as JsonValue;
}

const SPACES: JsonValue[] = [{ id: "default" }, { id: "trip", title: "Trip to Kyoto", leadBotId: "general" }];
const inList = ({ history: _, ...task }: Task) => task as unknown as JsonValue;

const ANSWERS: Partial<Record<Method, (request: Request) => JsonValue>> = {
  ListSchedules: () => ({}),
  ListSpaces: () => ({ spaces: SPACES }),
  ListTasks: () => ({ tasks: [...tasks.values()].map(inList) }),
  ListSpaceTimeline: ({ spaceId }) => ({ messages: spaceId === "default" ? timeline : [] }),
  ListSpaceActivity({ spaceId, pageToken }): JsonValue {
    if (spaceId !== "default") return {};
    return pageToken === "" ? { steps: LATEST, nextPageToken: "earlier" } : { steps: EARLIER };
  },
  GetTask: ({ id }) => taskOf(id) as unknown as JsonValue,
  CancelTask: cancel,
  ListSpending: () => ({
    days: [
      { day: "2026-12-23", spent: SPENT },
      { day: "2026-12-20", spent: { cny: 7.1, usd: 1.004, tokens: "9000000" } },
      { day: "2026-12-10", spent: { tokens: "1000", incomplete: true } },
      { day: "2026-11-20", spent: { cny: 700, usd: 100, tokens: "900000000" } },
    ],
    pricesOf: "2026-12-01",
    today: "2026-12-23",
  }),
  SendMessage: hear,
};

function answer(method: Method, request: Request): JsonValue {
  const own = ANSWERS[method];
  if (own === undefined) throw new HostError("dshNoFileError", "nothing was handed over");
  return own(request);
}

const host: Connection = {
  here: true,
  // What it throws, the promise rejects with.
  call: (method, request) => new Promise((resolve) => resolve(answer(method, request))),
  sync: (): Changes => ({
    async next() {
      if (queued.length === 0) await new Promise<void>((resolve) => (wake = resolve));
      return queued.shift();
    },
    close: () => {},
  }),
};

mount(() => (
  <Window id="main">
    <Shell computer={computerWith(host)} />
  </Window>
));
