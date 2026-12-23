import { TaskSchema, TaskState } from "@appxshell/dsh-protocol/a2a";
import { fromJson } from "@bufbuild/protobuf";
import { expect, test } from "nsh/test";

test("the app's own JavaScript engine reads a task from the protocol's JSON", () => {
  const task = fromJson(TaskSchema, {
    id: "task-1",
    status: { state: "TASK_STATE_INPUT_REQUIRED", timestamp: "2026-12-23T02:28:21Z" },
  });
  expect(task.status?.state).toBe(TaskState.INPUT_REQUIRED);
});
