// A host in the app's own process in which three tasks wait for the person, for the tests of the decisions: the app's
// pages, with a list of its spaces and tasks as the first. Each answer shows as the title of a task "Heard …", and the
// task that it is for goes on. The first answer with "Lose this" in it is lost, and "Late" comes after another device's.

import { Answer_Verdict, AnswerSchema } from "@appxshell/dsh-protocol/dsh";
import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "../home/fake-computer";
import { Shell } from "../home/Shell";

const task = (id: string, title: string, contextId: string, state: string, parts: JsonValue[] = []): JsonValue => ({
  id,
  contextId,
  status: { state, message: { messageId: `${id}-status`, role: "ROLE_AGENT", parts } },
  metadata: { "dsh.task": { title } },
});

const waits = (text: string, requestId: string, decision: Record<string, JsonValue>): JsonValue => ({
  text,
  metadata: { "dsh.decision": { id: requestId, requestId, ...decision } },
});

const WAITING = [
  task("shop", "Open the shop", "default", "TASK_STATE_INPUT_REQUIRED", [
    waits("Which day?", "one", {
      id: "one/day",
      kind: "KIND_QUESTION",
      options: [{ label: "Saturday", description: "More people" }, { label: "Monday" }],
    }),
    waits("Who comes?", "one", {
      id: "one/who",
      kind: "KIND_QUESTION",
      multiple: true,
      options: [{ label: "Neighbours" }, { label: "Friends" }],
    }),
  ]),
  task("sign", "Write the sign", "trip", "TASK_STATE_INPUT_REQUIRED", [
    waits("escalate sandbox to danger-full-access: The sign goes outside", "two", {
      kind: "KIND_APPROVAL",
      tool: "bash",
      toolInput: JSON.stringify({
        command: "echo open > ../sign.txt",
        description: "Write the sign",
        timeoutMs: 5000,
        sandbox_permissions: "danger-full-access",
        justification: "The sign goes outside",
      }),
    }),
  ]),
  task("name", "Find a name", "trip", "TASK_STATE_INPUT_REQUIRED", [
    waits("What is it called?", "three", { kind: "KIND_QUESTION" }),
  ]),
];

// The turn that asked goes on while its question waits.
const queued: JsonValue[] = [
  { versions: { dsh: "v1", a2a: "1.0" } },
  { activity: { spaceId: "default", working: {} } },
];
let wake: (() => void) | undefined;
const tell = (frame: JsonValue) => {
  queued.push(frame);
  wake?.();
};

let losing = true;

interface Waiting {
  contextId: string;
  status: { message: { parts: JsonValue[] } };
}

function hear({ message }: Request): JsonValue {
  const { taskId, parts } = message as unknown as {
    taskId: string;
    parts: { text: string; metadata: { "dsh.answer": JsonValue } }[];
  };
  const said = parts.map(({ text, metadata }) => {
    const { decisionId, selected, verdict } = fromJson(AnswerSchema, metadata["dsh.answer"]);
    return [decisionId, ...selected, verdict === Answer_Verdict.UNSPECIFIED ? "" : Answer_Verdict[verdict], text]
      .filter(Boolean)
      .join(" ");
  });
  if (said.some((one) => one.includes("Lose this")) && losing) {
    losing = false;
    throw new HostError("InternalError", "it was lost");
  }
  const late = said.some((one) => one.includes("Late"));
  const before = WAITING.find((one) => (one as { id: string }).id === taskId) as unknown as Waiting;
  const settled: JsonValue = {
    messageId: `${taskId}-settled`,
    contextId: before.contextId,
    role: "ROLE_USER",
    parts: [...before.status.message.parts, ...(parts as JsonValue[])],
  };
  setTimeout(() => {
    tell({ a2a: { message: settled } });
    tell({ a2a: { task: task(taskId, taskId, before.contextId, "TASK_STATE_WORKING") } });
    if (!late)
      tell({ a2a: { task: task(`${taskId}-heard`, `Heard ${said.join(", ")}`, "default", "TASK_STATE_COMPLETED") } });
  }, 300);
  if (late) throw new HostError("dshNotWaitingError", "somebody was faster");
  return {};
}

function answer(method: Method, request: Request): JsonValue {
  if (method === "ListSpaces") return { spaces: [{ id: "default" }, { id: "trip", title: "Trip to Kyoto" }] };
  if (method === "ListSchedules" || method === "ListBots") return {};
  if (method === "ListTasks") return { tasks: WAITING };
  if (method === "ListSpaceTimeline") {
    return {
      messages: [
        {
          messageId: "m1",
          contextId: request["spaceId"] ?? "",
          role: "ROLE_USER",
          parts: [{ text: "Open the shop, please" }],
          metadata: { "dsh.participant": { kind: "KIND_HUMAN" } },
        },
      ],
    };
  }
  if (method === "SendMessage") return hear(request);
  throw new HostError("dshNoFileError", "nothing was handed over");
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
