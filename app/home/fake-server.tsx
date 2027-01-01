// A server in the app's own process, for its tests: `Overview` on a `Connection` that follows a script. The first stream
// tells of two changes and ends; the second is refused, since dsh is gone; from the third on, the server has less and stays.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { type Connection, type Method, ServerError } from "../connection/index";
import { Overview } from "./Overview";

const task = (id: string, title: string, state: string, minute: number, contextId = "default"): JsonValue => ({
  id,
  contextId,
  status: { state, timestamp: `2026-12-23T02:0${minute}:00Z` },
  metadata: { "dsh.task": { title } },
});

const VERSIONS = { versions: { dsh: "v1", a2a: "1.0" } };
const DEFAULT = { id: "default" };
const GONE = new ServerError("dshOfflineError", "the connection to dsh was lost");

let streams = 0;

function answer(method: Method, request: Parameters<Connection["call"]>[1]): JsonValue {
  if (method === "ListSpaces") {
    return { spaces: streams === 1 ? [DEFAULT, { id: "trip", title: "Trip to Kyoto" }] : [DEFAULT] };
  }
  // Two pages, so that the second is asked for.
  if (request.pageToken !== "") {
    return { tasks: [task("asks", "Which date", "TASK_STATE_INPUT_REQUIRED", 0, "trip")] };
  }
  const tasks = [
    task("done", "Packing list", "TASK_STATE_COMPLETED", 5),
    task("busy", "Visa rules", "TASK_STATE_WORKING", 1),
  ];
  return { tasks, nextPageToken: "more" };
}

const server: Connection = {
  call: (method, request) => Promise.resolve(answer(method, request)),
  sync() {
    streams += 1;
    if (streams === 2) return { next: () => Promise.reject(GONE), close: () => {} };
    const frames: (() => Promise<JsonValue | undefined>)[] =
      streams === 1
        ? [
            () => Promise.resolve(VERSIONS),
            () => after(1000, { a2a: { task: task("busy", "Visa rules", "TASK_STATE_COMPLETED", 6) } }),
            () => after(1000, { space: { id: "new", title: "Garden" } }),
            () => after(1000, undefined),
          ]
        : [() => after(2000, VERSIONS)];
    return { next: () => frames.shift()?.() ?? new Promise(() => {}), close: () => {} };
  },
};

const after = (ms: number, frame: JsonValue | undefined) =>
  new Promise<JsonValue | undefined>((resolve) => setTimeout(() => resolve(frame), ms));

mount(() => (
  <Window id="main">
    <Overview server={server} />
  </Window>
));
