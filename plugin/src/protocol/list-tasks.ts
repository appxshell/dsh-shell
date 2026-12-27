import {
  type ListTasksRequest,
  type ListTasksResponse,
  ListTasksResponseSchema,
  type Task,
  TaskState,
} from "@appxshell/dsh-protocol/a2a";
import { create } from "@bufbuild/protobuf";
import { type Timestamp, timestampMs } from "@bufbuild/protobuf/wkt";

const DEFAULT_PAGE = 50;
const LARGEST_PAGE = 100;

/** Answers A2A's `ListTasks`: the tasks that match, the last changed first, one page at a time. */
export function list(tasks: Iterable<Task>, request: ListTasksRequest): ListTasksResponse {
  const { contextId, status, statusTimestampAfter: after, pageToken, historyLength, includeArtifacts } = request;
  const matching = [...tasks]
    .filter((task) => contextId === "" || task.contextId === contextId)
    .filter((task) => status === TaskState.UNSPECIFIED || task.status?.state === status)
    .filter((task) => after === undefined || time(task.status?.timestamp) >= time(after))
    .toSorted((one, other) => (place(one) < place(other) ? 1 : -1));

  const pageSize = Math.min(Math.max(request.pageSize ?? DEFAULT_PAGE, 1), LARGEST_PAGE);
  // The token is the place of the last task on the page before, so tasks that change in between shift nothing.
  const rest = pageToken === "" ? matching : matching.filter((task) => place(task) < pageToken);
  const page = rest.slice(0, pageSize);
  const last = page.at(-1);
  return create(ListTasksResponseSchema, {
    tasks: page.map((task) => ({
      ...shorten(task, historyLength),
      artifacts: includeArtifacts === true ? task.artifacts : [],
    })),
    nextPageToken: last !== undefined && rest.length > page.length ? place(last) : "",
    pageSize,
    totalSize: matching.length,
  });
}

/** The same task with at most this many of its latest messages. */
export function shorten(task: Task, historyLength: number | undefined): Task {
  if (historyLength === undefined) return task;
  return { ...task, history: historyLength > 0 ? task.history.slice(-historyLength) : [] };
}

/** Sorts as text the way tasks are listed, and differs between any two tasks. */
function place({ id, status }: Task): string {
  return `${String(time(status?.timestamp)).padStart(15, "0")}.${id}`;
}

function time(timestamp: Timestamp | undefined): number {
  return timestamp === undefined ? 0 : timestampMs(timestamp);
}
