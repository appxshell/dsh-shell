// A server in the app's own process, for its tests: `Overview` on a `Connection` that follows a script. The first stream
// tells of one change and breaks off; from the second on, the server has less and stays.

import type { JsonValue } from "@bufbuild/protobuf";
import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { type Connection, ServerError } from "../connection/index";
import { Overview } from "./Overview";

const task = (id: string, title: string, state: string, minute: number, contextId = "default"): JsonValue => ({
  id,
  contextId,
  status: { state, timestamp: `2026-12-23T02:0${minute}:00Z` },
  metadata: { "dsh.task": { title } },
});

const VERSIONS = { versions: { dsh: "v1", a2a: "1.0" } };
const DEFAULT = { id: "default" };

let streams = 0;

function answer(method: string, request: JsonValue): JsonValue {
  if (method === "ListSpaces") {
    return { spaces: streams === 1 ? [DEFAULT, { id: "trip", title: "Trip to Kyoto" }] : [DEFAULT] };
  }
  // Two pages, so that the second is asked for.
  if ((request as { pageToken: string }).pageToken !== "") {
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
    const frames: (() => Promise<JsonValue>)[] =
      streams === 1
        ? [
            () => Promise.resolve(VERSIONS),
            () => after(1000, { a2a: { task: task("busy", "Visa rules", "TASK_STATE_COMPLETED", 6) } }),
            () => after(1000, { space: { id: "new", title: "Garden" } }),
            () =>
              after(1000, null).then(() => {
                throw new ServerError("dshOfflineError", "the connection to dsh was lost");
              }),
          ]
        : [() => after(2000, VERSIONS)];
    return { next: () => frames.shift()?.() ?? new Promise(() => {}), close: () => {} };
  },
};

const after = (ms: number, frame: JsonValue) =>
  new Promise<JsonValue>((resolve) => setTimeout(() => resolve(frame), ms));

mount(() => (
  <Window id="main">
    <Overview server={server} />
  </Window>
));
