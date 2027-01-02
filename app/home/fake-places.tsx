// A host in the app's own process with something in each of the app's places, for the tests of how they hang together. A
// message comes in the trip's space a moment after the start. With `empty` in the storage nothing is there yet, and with
// `gone` the host answers once and then no more.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount, Storage } from "nsh";
import { Window } from "nsh/desktop";

import { type Changes, type Connection, HostError, type Method, type Request } from "../connection/index";
import { computerWith } from "./fake-computer";
import { Shell } from "./Shell";

const isSet = async (name: string) => (await Storage.getItem(name)) !== null;
const empty = await isSet("empty");
const gone = await isSet("gone");

const SPACES: JsonValue[] = [
  { id: "default" },
  { id: "trip", title: "Trip to Kyoto", leadBotId: "general" },
  { id: "shop", title: "Shop", leadBotId: "general" },
];

const task = (id: string, title: string, contextId: string, state: string, more: Record<string, JsonValue> = {}) => ({
  id,
  contextId,
  status: { state, timestamp: "2026-12-23T02:00:00Z" },
  metadata: { "dsh.task": { title } },
  ...more,
});

const PLAN = {
  artifactId: "plan",
  parts: [{ url: "dsh-file:plan/1", filename: "plan.md" }],
  metadata: {
    "dsh.deliverable": { spaceId: "trip", taskId: "route", version: 1, deliveredAt: "2026-12-23T02:00:00Z" },
  },
};
const TASKS: JsonValue[] = [
  task("hotel", "Book the hotel", "trip", "TASK_STATE_INPUT_REQUIRED"),
  task("visa", "Visa rules", "default", "TASK_STATE_WORKING"),
  task("route", "Plan the route", "trip", "TASK_STATE_COMPLETED", { artifacts: [PLAN] }),
];

const says = (messageId: string, contextId: string, text: string): JsonValue => ({
  messageId,
  contextId,
  role: "ROLE_AGENT",
  parts: [{ text }],
  metadata: { "dsh.participant": { kind: "KIND_BOT", displayName: "General Bot" } },
});

const said: Record<string, JsonValue[]> = Object.fromEntries(
  ["default", "trip", "shop"].map((id) => [id, [says(`first-${id}`, id, `Hello from ${id}`)]]),
);
const NEWS = says("news", "trip", "The hotel has a room");

function answer(method: Method, { spaceId }: Request): JsonValue {
  const id = typeof spaceId === "string" ? spaceId : "";
  if (method === "ListSchedules" || method === "ListBots") return {};
  if (method === "ListSpaces") return { spaces: empty ? SPACES.slice(0, 1) : SPACES };
  if (method === "ListTasks") return { tasks: empty ? [] : TASKS };
  if (method === "ListSpaceTimeline") return { messages: empty ? [] : [...(said[id] ?? [])] };
  if (method === "GetSpaceContents") return { spaceId: id };
  throw new HostError("dshNoFileError", "nothing was handed over there");
}

let streams = 0;

const host: Connection = {
  here: true,
  // What it throws, the promise rejects with.
  call: (method, request) => new Promise((resolve) => resolve(answer(method, request))),
  sync(): Changes {
    streams += 1;
    if (gone && streams > 1) {
      return { next: () => Promise.reject(new HostError("dshOfflineError", "no dsh")), close: () => {} };
    }
    const frames = [
      () => Promise.resolve<JsonValue>({ versions: { dsh: "v1", a2a: "1.0" } }),
      () =>
        after(600, () => {
          if (gone) return undefined;
          said["trip"]?.push(NEWS);
          return { a2a: { message: NEWS } };
        }),
    ];
    return { next: () => frames.shift()?.() ?? new Promise(() => {}), close: () => {} };
  },
};

const after = (ms: number, frame: () => JsonValue | undefined) =>
  new Promise<JsonValue | undefined>((resolve) => setTimeout(() => resolve(frame()), ms));

mount(() => (
  <Window id="main">
    <Shell computer={computerWith(host)} />
  </Window>
));
